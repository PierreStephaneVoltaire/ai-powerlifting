package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"

	"powerlifting/profile/internal/apperr"
	"powerlifting/profile/internal/auth"
	"powerlifting/profile/internal/access"
	"powerlifting/profile/internal/people"
	"powerlifting/profile/internal/store"
	"powerlifting/profile/internal/value"
)

const (
	discordCDN            = "https://cdn.discordapp.com/avatars/"
	discordIssuer         = "https://discord.com"
	identityCacheTTL      = 60 * time.Second
	discordAvatarCacheTTL = 15 * time.Minute
	identityCachePrefix   = "pl:identity:"
	identityIndexPrefix   = "pl:identity-keys:"
	discordAvatarPrefix   = "pl:discord-avatar:"
)

type cachedIdentity struct {
	Result          map[string]any `json:"result"`
	AIAccessPresent bool           `json:"ai_access_present"`
	AIAccess        bool           `json:"ai_access"`
	AIAccessExpires int            `json:"ai_access_expires"`
	DiscordSubjects []string       `json:"discord_subjects"`
}

var discordSubject = regexp.MustCompile(`^\d{1,32}$`)

func identityKey(issuer, sub string) string {
	sum := sha256.Sum256([]byte(issuer + "\x00" + sub))
	return "Identity#" + hex.EncodeToString(sum[:])
}

func (s *Service) registerIdentity() {
	s.handlers["identity_resolve"] = s.identityResolve
}

func identityCacheKey(issuer, sub string) string {
	return identityCachePrefix + identityKey(issuer, sub)
}

func identityIndexKey(pk string) string {
	return identityIndexPrefix + pk
}

func (s *Service) invalidateIdentity(ctx context.Context, pks ...string) {
	if s.deps.Cache == nil {
		return
	}
	seen := map[string]bool{}
	for _, pk := range pks {
		if pk == "" || seen[pk] {
			continue
		}
		seen[pk] = true
		s.deps.Cache.ForgetIndex(ctx, identityIndexKey(pk))
	}
}

func (s *Service) invalidateOnWrite(ctx context.Context, name string, caller auth.Caller, granted *access.Context, result any) {
	if s.deps.Cache == nil {
		return
	}
	switch name {
	case "settings_update_nickname", "settings_update_profile", "settings_update_age_class",
		"settings_update_ranking_location", "settings_update_role", "settings_update_onboarding_profile",
		"settings_update_athlete_basics", "settings_update_avatar", "settings_publication_update",
		"settings_tag_add", "settings_tag_propose", "settings_tag_remove", "settings_tag_approve",
		"relationship_respond", "relationship_revoke":
		pks := []string{caller.Person, caller.Athlete, granted.SettingsPK, granted.OwnAthletePK}
		if obj, ok := result.(map[string]any); ok {
			pks = append(pks, value.Str(obj["pk"]), value.Str(obj["athlete_person_pk"]), value.Str(obj["grantee_person_pk"]), value.Str(obj["athlete_mapped_pk"]), value.Str(obj["grantee_mapped_pk"]))
		}
		s.invalidateIdentity(ctx, pks...)
	}
}

func (s *Service) cachedDiscordAvatar(ctx context.Context, subject string) string {
	if subject == "" || s.deps.Discord == nil {
		return ""
	}
	key := discordAvatarPrefix + subject
	if s.deps.Cache != nil {
		if raw, ok := s.deps.Cache.Get(ctx, key); ok {
			return string(raw)
		}
	}
	avatar := s.deps.Discord.Avatar(ctx, subject)
	if s.deps.Cache != nil {
		s.deps.Cache.Set(ctx, key, []byte(avatar), discordAvatarCacheTTL)
	}
	return avatar
}

func (s *Service) discordAvatar(ctx context.Context, args map[string]any) string {
	if given, ok := args["avatar_url"].(string); ok && strings.HasPrefix(given, discordCDN) {
		return given
	}
	var subjects []string
	if list, ok := args["discord_subjects"].([]any); ok {
		for _, entry := range list {
			if value.Truthy(entry) {
				subjects = append(subjects, value.Str(entry))
			}
		}
	}
	if args["provider"] == "discord" && value.Truthy(args["sub"]) {
		subjects = append([]string{value.Str(args["sub"])}, subjects...)
	}
	if len(subjects) == 0 || s.deps.Discord == nil {
		return ""
	}
	return s.cachedDiscordAvatar(ctx, subjects[0])
}

func (s *Service) avatarForPerson(ctx context.Context, args map[string]any, person value.Item) string {
	if person != nil && (uploaded(person) || value.Truthy(person["avatar_url"])) {
		return ""
	}
	return s.discordAvatar(ctx, args)
}

func uploaded(person value.Item) bool {
	return person["avatar_source"] == "upload" || strings.HasPrefix(value.Str(value.Or(person["avatar_url"], "")), "/api/")
}

func (s *Service) syncAvatar(ctx context.Context, person value.Item, avatar string) (value.Item, error) {
	if avatar == "" || uploaded(person) || person["avatar_url"] == avatar {
		return person, nil
	}
	err := s.people.Update(ctx, value.Str(person["pk"]), store.Update{
		Expression: "SET avatar_url = :avatar, avatar_source = :source",
		Condition:  "attribute_exists(pk)",
		Values:     map[string]any{":avatar": avatar, ":source": "discord"},
	})
	if err != nil {
		return nil, err
	}
	updated := value.CopyItem(person)
	updated["avatar_url"], updated["avatar_source"] = avatar, "discord"
	return updated, nil
}

func (s *Service) identitySettings(item value.Item) map[string]any {
	settings := s.people.Settings(item).Map()
	for _, field := range []string{"identity_issuer", "identity_provider", "identity_sub"} {
		if value.Truthy(item[field]) {
			settings[field] = value.Str(item[field])
		}
	}
	return settings
}

func (s *Service) linkedPerson(ctx context.Context, issuer, sub string, discordSubjects []string) (value.Item, error) {
	rows, err := s.people.All(ctx)
	if err != nil {
		return nil, err
	}
	var matches []value.Item
	for _, item := range rows {
		exact := item["identity_issuer"] == issuer && value.Str(item["identity_sub"]) == sub
		verified := value.Truthy(item["discord_id"]) && slices.Contains(discordSubjects, value.Str(item["discord_id"]))
		if exact || verified {
			matches = append(matches, item)
		}
	}
	if len(matches) > 1 {
		return nil, apperr.Validation("Provider subject is linked to multiple Persons; operator repair required")
	}
	if len(matches) == 0 {
		return nil, nil
	}
	return matches[0], nil
}

func stringList(raw any) []string {
	list, _ := raw.([]any)
	out := make([]string, 0, len(list))
	for _, entry := range list {
		out = append(out, value.Str(entry))
	}
	return out
}

func sameSubjects(cached, incoming []string) bool {
	if len(incoming) == 0 {
		return true
	}
	for _, subject := range incoming {
		if !slices.Contains(cached, subject) {
			return false
		}
	}
	return true
}

func (s *Service) loadCachedIdentity(ctx context.Context, cacheKey, provider string, args map[string]any, discordSubjects []string) (map[string]any, bool) {
	if s.deps.Cache == nil {
		return nil, false
	}
	raw, ok := s.deps.Cache.Get(ctx, cacheKey)
	if !ok {
		return nil, false
	}
	var entry cachedIdentity
	if err := json.Unmarshal(raw, &entry); err != nil || entry.Result == nil {
		return nil, false
	}
	if allowed, present := args["ai_access"].(bool); present && provider == "authentik" {
		expires := value.IntOf(args["ai_access_expires"], 0)
		if !entry.AIAccessPresent || entry.AIAccess != allowed || entry.AIAccessExpires != expires {
			return nil, false
		}
	}
	if !sameSubjects(entry.DiscordSubjects, discordSubjects) {
		return nil, false
	}
	return entry.Result, true
}

func (s *Service) storeCachedIdentity(ctx context.Context, cacheKey, pk, provider string, args map[string]any, discordSubjects []string, resolved map[string]any) {
	if s.deps.Cache == nil || pk == "" {
		return
	}
	allowed, present := args["ai_access"].(bool)
	cachedResult := make(map[string]any, len(resolved))
	for k, v := range resolved {
		cachedResult[k] = v
	}
	cachedResult["created"] = false
	entry := cachedIdentity{
		Result:          cachedResult,
		AIAccessPresent: present && provider == "authentik",
		AIAccess:        allowed,
		AIAccessExpires: value.IntOf(args["ai_access_expires"], 0),
		DiscordSubjects: slices.Clone(discordSubjects),
	}
	raw, err := json.Marshal(entry)
	if err != nil {
		return
	}
	s.deps.Cache.Set(ctx, cacheKey, raw, identityCacheTTL)
	s.deps.Cache.Remember(ctx, identityIndexKey(pk), cacheKey, identityCacheTTL)
}

func (s *Service) identityResolve(ctx context.Context, req *Request) (any, error) {
	args := req.Args
	provider, _ := args["provider"].(string)
	issuer := people.Strip(value.Str(args["issuer"]))
	sub := people.Strip(value.Str(args["sub"]))
	if (provider != "discord" && provider != "authentik") || !value.Truthy(args["issuer"]) || !value.Truthy(args["sub"]) {
		return nil, apperr.Validation("Verified issuer, provider, and subject are required")
	}
	discordSubjects := stringList(args["discord_subjects"])
	cacheKey := identityCacheKey(issuer, sub)
	if cached, ok := s.loadCachedIdentity(ctx, cacheKey, provider, args, discordSubjects); ok {
		return cached, nil
	}
	resolved, person, err := s.resolveIdentity(ctx, args, provider, issuer, sub, discordSubjects)
	if err != nil {
		return nil, err
	}
	pk := value.Str(resolved["settings"].(map[string]any)["pk"])
	if allowed, present := args["ai_access"].(bool); present && provider == "authentik" {
		if person == nil {
			person, err = s.people.Get(ctx, pk)
			if err != nil {
				return nil, err
			}
		}
		expires := value.IntOf(args["ai_access_expires"], 0)
		if person["ai_access"] != allowed || value.IntOf(person["ai_access_expires"], 0) != expires {
			if err := s.people.Update(ctx, pk, store.Update{Expression: "SET ai_access = :access, ai_access_expires = :expires", Condition: "attribute_exists(pk)", Values: map[string]any{":access": allowed, ":expires": expires}}); err != nil {
				return nil, err
			}
			s.invalidateIdentity(ctx, pk)
		}
	}
	if err := s.linkDiscordSubjects(ctx, pk, discordSubjects); err != nil {
		return nil, err
	}
	settings, _ := resolved["settings"].(map[string]any)
	selected, err := s.tags.Selected(ctx, settings["tags"], nil)
	if err != nil {
		return nil, err
	}
	settings["tags"] = selected.Maps()
	resolved["settings"] = settings
	s.storeCachedIdentity(ctx, cacheKey, pk, provider, args, discordSubjects, resolved)
	return resolved, nil
}

func (s *Service) resolveIdentity(ctx context.Context, args map[string]any, provider, issuer, sub string, discordSubjects []string) (map[string]any, value.Item, error) {
	users := s.deps.DB.Tables.User
	key := identityKey(issuer, sub)
	pointer, err := s.deps.DB.Get(ctx, users, store.PK(key))
	if err != nil {
		return nil, nil, err
	}
	if pointer != nil {
		person, err := s.people.Get(ctx, value.Str(pointer["mapped_pk"]))
		if err != nil {
			return nil, nil, err
		}
		if person != nil {
			avatar := s.avatarForPerson(ctx, args, person)
			synced, err := s.syncAvatar(ctx, person, avatar)
			if err != nil {
				return nil, nil, err
			}
			return map[string]any{"settings": s.identitySettings(synced), "created": false}, synced, nil
		}
	}
	linked, err := s.linkedPerson(ctx, issuer, sub, discordSubjects)
	if err != nil {
		return nil, nil, err
	}
	pointerItem := func(mapped string) value.Item {
		return value.Item{"pk": key, "mapped_pk": mapped, "identity_issuer": issuer, "identity_provider": provider, "identity_sub": sub}
	}
	if linked != nil {
		person := value.Str(linked["pk"])
		err := s.deps.DB.Transact(ctx, []store.Write{
			{
				Kind: store.WriteUpdate, Table: users, Key: store.PK(person),
				Update:    "SET identity_issuer = if_not_exists(identity_issuer, :issuer), identity_provider = if_not_exists(identity_provider, :provider), identity_sub = if_not_exists(identity_sub, :sub), #roles = if_not_exists(#roles, :roles)",
				Names:     map[string]string{"#roles": "roles"},
				Values:    map[string]any{":issuer": issuer, ":provider": provider, ":sub": sub, ":roles": []any{"athlete"}},
				Condition: "attribute_exists(pk)",
			},
			{Kind: store.WritePut, Table: users, Item: pointerItem(person), Condition: "attribute_not_exists(pk)"},
		})
		if err != nil {
			if !errors.Is(err, store.ErrTransactionCanceled) {
				return nil, nil, err
			}
			winner, err := s.deps.DB.Get(ctx, users, store.PK(key))
			if err != nil {
				return nil, nil, err
			}
			if winner == nil || value.Str(winner["mapped_pk"]) != person {
				return nil, nil, apperr.Validation("Provider subject linkage changed; retry authentication")
			}
		}
		fresh, err := s.people.Get(ctx, person)
		if err != nil {
			return nil, nil, err
		}
		avatar := s.avatarForPerson(ctx, args, fresh)
		synced, err := s.syncAvatar(ctx, fresh, avatar)
		if err != nil {
			return nil, nil, err
		}
		return map[string]any{"settings": s.identitySettings(synced), "created": false}, synced, nil
	}

	now := s.deps.Env.Stamp()
	displayName := people.Truncate(people.Strip(value.Str(value.Or(args["display_name"], ""))), 80)
	username := "person_" + s.deps.Env.ID()[:24]
	avatar := s.discordAvatar(ctx, args)
	given, _ := args["avatar_url"].(string)
	var avatarURL, avatarSource any
	if avatar != "" {
		avatarURL, avatarSource = avatar, "discord"
	} else if _, isText := args["avatar_url"].(string); isText {
		avatarURL = given
	}
	discordID, discordName := "", ""
	if provider == "discord" {
		discordID, discordName = sub, displayName
	}
	person := value.Item{
		"pk": username, "mapped_pk": username, "username": username,
		"identity_issuer": issuer, "identity_provider": provider, "identity_sub": sub,
		"discord_id": discordID, "discord_username": discordName,
		"avatar_url": avatarURL, "avatar_source": avatarSource,
		"nickname": username, "profile_visibility": "private",
		"display_name":                    value.Or(displayName, username),
		"bio":                             "",
		"public_training_summary_enabled": false,
		"ranking_country":                 nil, "ranking_region": nil,
		"age_class": "open", "sex": nil, "bodyweight_kg": nil, "training_maxes": nil,
		"federations": []any{}, "roles": []any{}, "active_role": "athlete",
		"athlete_basics_complete": false, "profile_complete": false,
		"created_at": now, "updated_at": now,
	}
	err = s.deps.DB.Transact(ctx, []store.Write{
		{Kind: store.WritePut, Table: users, Item: person, Condition: "attribute_not_exists(pk)"},
		{Kind: store.WritePut, Table: users, Item: pointerItem(username), Condition: "attribute_not_exists(pk)"},
	})
	if err == nil {
		return map[string]any{"settings": s.identitySettings(person), "created": true}, person, nil
	}
	if !errors.Is(err, store.ErrTransactionCanceled) {
		return nil, nil, err
	}
	raced, err := s.deps.DB.Get(ctx, users, store.PK(key))
	if err != nil || raced == nil {
		return nil, nil, apperr.Internal("identity pointer missing after conflict")
	}
	winner, err := s.people.Get(ctx, value.Str(raced["mapped_pk"]))
	if err != nil || winner == nil {
		return nil, nil, apperr.Internal("identity person missing after conflict")
	}
	return map[string]any{"settings": s.identitySettings(winner), "created": false}, winner, nil
}

func (s *Service) linkedSubjects(ctx context.Context, person string, subjects []string) (map[string]bool, error) {
	linked := map[string]bool{}
	for _, subject := range subjects {
		pointer, err := s.deps.DB.Get(ctx, s.deps.DB.Tables.User, store.PK(identityKey(discordIssuer, subject)))
		if err != nil {
			return nil, err
		}
		if pointer != nil && pointer["mapped_pk"] == person && pointer["identity_issuer"] == discordIssuer && pointer["identity_provider"] == "discord" && pointer["identity_sub"] == subject {
			linked[subject] = true
		}
	}
	return linked, nil
}

func (s *Service) linkDiscordSubjects(ctx context.Context, person string, subjects []string) error {
	unique := slices.Clone(subjects)
	sort.Strings(unique)
	unique = slices.Compact(unique)
	if len(unique) == 0 {
		return nil
	}
	if person == "" || len(unique) > 99 {
		return apperr.Validation("Invalid Discord aliases")
	}
	for _, subject := range unique {
		if !discordSubject.MatchString(subject) {
			return apperr.Validation("Invalid Discord subject")
		}
	}
	already, err := s.linkedSubjects(ctx, person, unique)
	if err != nil {
		return err
	}
	var pending []string
	for _, subject := range unique {
		if !already[subject] {
			pending = append(pending, subject)
		}
	}
	if len(pending) == 0 {
		return nil
	}
	users := s.deps.DB.Tables.User
	writes := []store.Write{{Kind: store.WriteCheck, Table: users, Key: store.PK(person), Condition: "attribute_exists(pk)"}}
	for _, subject := range pending {
		writes = append(writes, store.Write{
			Kind:  store.WritePut,
			Table: users,
			Item: value.Item{
				"pk": identityKey(discordIssuer, subject), "mapped_pk": person, "identity_issuer": discordIssuer,
				"identity_provider": "discord", "identity_sub": subject,
			},
			Condition: "attribute_not_exists(pk) OR (mapped_pk = :person AND identity_issuer = :issuer AND identity_provider = :provider AND identity_sub = :subject)",
			Values:    map[string]any{":person": person, ":issuer": discordIssuer, ":provider": "discord", ":subject": subject},
		})
	}
	err = s.deps.DB.Transact(ctx, writes)
	if err == nil {
		s.invalidateIdentity(ctx, person)
		if s.deps.Cache != nil {
			keys := make([]string, 0, len(pending))
			for _, subject := range pending {
				keys = append(keys, identityCacheKey(discordIssuer, subject))
			}
			s.deps.Cache.Del(ctx, keys...)
		}
		return nil
	}
	if !errors.Is(err, store.ErrTransactionCanceled) {
		return err
	}
	linked, lookupErr := s.linkedSubjects(ctx, person, pending)
	if lookupErr != nil {
		return lookupErr
	}
	if len(linked) != len(pending) {
		return err
	}
	return nil
}
