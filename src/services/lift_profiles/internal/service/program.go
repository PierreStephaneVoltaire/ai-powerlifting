package service

import (
	"context"
	"errors"
	"math/rand/v2"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"

	"powerlifting/liftprofiles/internal/apperr"
	"powerlifting/liftprofiles/internal/execution"
	"powerlifting/liftprofiles/internal/profile"
)

const (
	maxTransactionConflictAttempts = 4
	baseTransactionRetryDelay      = 25 * time.Millisecond
)

type ProgramDB interface {
	GetItem(context.Context, *dynamodb.GetItemInput, ...func(*dynamodb.Options)) (*dynamodb.GetItemOutput, error)
	UpdateItem(context.Context, *dynamodb.UpdateItemInput, ...func(*dynamodb.Options)) (*dynamodb.UpdateItemOutput, error)
}

type programTransaction interface {
	TransactWriteItems(context.Context, *dynamodb.TransactWriteItemsInput, ...func(*dynamodb.Options)) (*dynamodb.TransactWriteItemsOutput, error)
}

type Programs struct {
	DB          ProgramDB
	Table       string
	Definitions profile.Definitions
	Now         func() time.Time
	Sleep       func(context.Context, time.Duration) error
	Bump        func(context.Context, string)
}

func (p Programs) Context(ctx context.Context, athlete string) map[string]any {
	sk, err := p.current(ctx, athlete)
	if err != nil {
		return nil
	}
	output, err := p.DB.GetItem(ctx, &dynamodb.GetItemInput{TableName: aws.String(p.Table), Key: programKey(athlete, sk), ConsistentRead: aws.Bool(true)})
	if err != nil || len(output.Item) == 0 {
		return nil
	}
	var result map[string]any
	if attributevalue.UnmarshalMap(output.Item, &result) != nil {
		return nil
	}
	return result
}

func programKey(athlete, sk string) map[string]types.AttributeValue {
	return map[string]types.AttributeValue{"pk": &types.AttributeValueMemberS{Value: athlete}, "sk": &types.AttributeValueMemberS{Value: sk}}
}

func (p Programs) current(ctx context.Context, athlete string) (string, error) {
	output, err := p.DB.GetItem(ctx, &dynamodb.GetItemInput{TableName: aws.String(p.Table), Key: programKey(athlete, "program#current"), ConsistentRead: aws.Bool(true)})
	if err != nil {
		return "", err
	}
	ref, ok := output.Item["ref_sk"].(*types.AttributeValueMemberS)
	if !ok || ref.Value == "" {
		return "", apperr.NotFound("Program not found")
	}
	return ref.Value, nil
}

func (p Programs) Update(ctx context.Context, args map[string]any, _ execution.Inferer) (any, error) {
	athlete, _ := args["pk"].(string)
	sk, err := p.current(ctx, athlete)
	if err != nil {
		return nil, err
	}
	loaded, err := p.DB.GetItem(ctx, &dynamodb.GetItemInput{TableName: aws.String(p.Table), Key: programKey(athlete, sk), ConsistentRead: aws.Bool(true)})
	if err != nil {
		return nil, err
	}
	if len(loaded.Item) == 0 {
		return nil, apperr.NotFound("Program not found: %s", sk)
	}
	var stored map[string]any
	if err := attributevalue.UnmarshalMap(loaded.Item, &stored); err != nil {
		return nil, err
	}
	existing, _ := stored["lift_profiles"].([]any)
	requested, _ := args["lift_profiles"].([]any)
	profiles := p.Definitions.Normalize(requested, existing)
	encoded, err := attributevalue.Marshal(profiles)
	if err != nil {
		return nil, err
	}
	now := time.Now
	if p.Now != nil {
		now = p.Now
	}
	stamp := now().UTC().Format(time.RFC3339Nano)
	names := map[string]string{"#profiles": "lift_profiles", "#meta": "meta", "#updated": "updated_at"}
	values := map[string]types.AttributeValue{":profiles": encoded, ":updated": &types.AttributeValueMemberS{Value: stamp}}
	condition := "attribute_exists(pk)"
	if old, present := loaded.Item["lift_profiles"]; present {
		condition += " AND #profiles = :old"
		values[":old"] = old
	} else {
		condition += " AND attribute_not_exists(#profiles)"
	}
	update := "SET #profiles = :profiles, #meta.#updated = :updated"
	if _, ok := stored["meta"].(map[string]any); !ok {
		update = "SET #profiles = :profiles, #meta = :meta"
		values[":meta"] = &types.AttributeValueMemberM{Value: map[string]types.AttributeValue{"updated_at": &types.AttributeValueMemberS{Value: stamp}}}
		delete(names, "#updated")
		delete(values, ":updated")
		if old, present := loaded.Item["meta"]; present {
			condition += " AND #meta = :old_meta"
			values[":old_meta"] = old
		} else {
			condition += " AND attribute_not_exists(#meta)"
		}
	}
	writer, ok := p.DB.(programTransaction)
	if !ok {
		return nil, apperr.Uncertain("Program update unavailable")
	}
	input := &dynamodb.TransactWriteItemsInput{TransactItems: []types.TransactWriteItem{
		{ConditionCheck: &types.ConditionCheck{TableName: aws.String(p.Table), Key: programKey(athlete, "program#current"), ConditionExpression: aws.String("ref_sk = :selected"), ExpressionAttributeValues: map[string]types.AttributeValue{":selected": &types.AttributeValueMemberS{Value: sk}}}},
		{Update: &types.Update{TableName: aws.String(p.Table), Key: programKey(athlete, sk), UpdateExpression: aws.String(update), ConditionExpression: aws.String(condition), ExpressionAttributeNames: names, ExpressionAttributeValues: values}},
	}}
	sleep := p.Sleep
	if sleep == nil {
		sleep = sleepContext
	}
	for attempt := 0; attempt < maxTransactionConflictAttempts; attempt++ {
		_, err = writer.TransactWriteItems(ctx, input)
		if err == nil {
			break
		}
		if isConditionalConflict(err) {
			return nil, apperr.Conflict("Program changed; retry the update")
		}
		if !hasCancellationReason(err, "TransactionConflict") {
			return nil, err
		}
		if attempt == maxTransactionConflictAttempts-1 {
			return nil, apperr.Conflict("Program is busy; retry the update")
		}
		if waitErr := sleep(ctx, transactionRetryDelay(attempt)); waitErr != nil {
			return nil, waitErr
		}
	}
	if p.Bump != nil {
		p.Bump(ctx, athlete)
	}
	return map[string]any{"success": true, "lift_profiles": profiles, "sk": sk, "updated_at": stamp}, nil
}

func isConditionalConflict(err error) bool {
	var conflict *types.ConditionalCheckFailedException
	return errors.As(err, &conflict) || hasCancellationReason(err, "ConditionalCheckFailed")
}

func hasCancellationReason(err error, code string) bool {
	var canceled *types.TransactionCanceledException
	if !errors.As(err, &canceled) {
		return false
	}
	for _, reason := range canceled.CancellationReasons {
		if aws.ToString(reason.Code) == code {
			return true
		}
	}
	return false
}

func transactionRetryDelay(attempt int) time.Duration {
	base := baseTransactionRetryDelay << attempt
	return base + time.Duration(rand.Int64N(int64(base)))
}

func sleepContext(ctx context.Context, delay time.Duration) error {
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}
