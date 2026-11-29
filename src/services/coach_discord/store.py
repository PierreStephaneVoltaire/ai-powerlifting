import json
import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone

import boto3
from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import BotoCoreError, ClientError


logger = logging.getLogger("coach.discord")


@dataclass
class Registration:
    label: str
    bot_token: str = field(repr=False)
    channel_id: str
    webhook_id: str = field(default_factory=lambda: f"wh_{uuid.uuid4().hex[:12]}")
    conversation_id: str = field(default_factory=lambda: f"conv_{uuid.uuid4().hex[:12]}")
    status: str = "active"
    created_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class RegistrationStore:
    def __init__(self, table_name: str, partition: str, region: str, table=None, ssm=None):
        self.partition = partition
        self.table = table or boto3.resource("dynamodb", region_name=region).Table(table_name)
        self.ssm = ssm or boto3.client("ssm", region_name=region)

    @staticmethod
    def _parameter_name(webhook_id: str) -> str:
        return f"/nolift/discord/webhooks/{webhook_id}"

    def _read_token(self, name: str) -> str:
        return self.ssm.get_parameter(Name=name, WithDecryption=True)["Parameter"]["Value"]

    def _store_token(self, name: str, token: str) -> None:
        self.ssm.put_parameter(Name=name, Value=token, Type="SecureString", Tier="Standard")

    def _item(self, registration: Registration, parameter_name: str) -> dict:
        return {
            "pk": self.partition,
            "sk": registration.webhook_id,
            "webhook_id": registration.webhook_id,
            "conversation_id": registration.conversation_id,
            "platform": "discord",
            "label": registration.label,
            "status": registration.status,
            "created_at": registration.created_at,
            "config_json": json.dumps({"bot_token_ssm_param": parameter_name, "channel_id": registration.channel_id}),
            "pinned_specialist": "",
            "self_aware": 0,
        }

    def _migrate_token(self, item: dict, config: dict, parameter_name: str) -> None:
        try:
            try:
                self._store_token(parameter_name, config["bot_token"])
            except self.ssm.exceptions.ParameterAlreadyExists:
                if self._read_token(parameter_name) != config["bot_token"]:
                    logger.warning("Discord token migration found a conflicting parameter for %s", item["webhook_id"])
                    return
            self.table.update_item(
                Key={"pk": self.partition, "sk": item["sk"]},
                UpdateExpression="SET config_json = :config",
                ConditionExpression=Attr("config_json").eq(item["config_json"]),
                ExpressionAttributeValues={
                    ":config": json.dumps({
                        **{key: value for key, value in config.items() if key != "bot_token"},
                        "bot_token_ssm_param": parameter_name,
                    }),
                },
            )
        except self.table.meta.client.exceptions.ConditionalCheckFailedException:
            return
        except (BotoCoreError, ClientError) as err:
            logger.warning("Discord token migration will retry for %s (%s)", item["webhook_id"], type(err).__name__)

    def _registration(self, item: dict) -> Registration:
        config = json.loads(item.get("config_json") or "{}")
        parameter_name = self._parameter_name(item["webhook_id"])
        if "bot_token_ssm_param" in config:
            if config["bot_token_ssm_param"] != parameter_name:
                raise ValueError("Invalid Discord token parameter")
            token = self._read_token(parameter_name)
        else:
            token = config["bot_token"]
            self._migrate_token(item, config, parameter_name)
        return Registration(
            label=item["label"],
            bot_token=token,
            channel_id=str(config["channel_id"]),
            webhook_id=item["webhook_id"],
            conversation_id=item["conversation_id"],
            status=item["status"],
            created_at=item["created_at"],
        )

    def create(self, registration: Registration) -> Registration:
        parameter_name = self._parameter_name(registration.webhook_id)
        self._store_token(parameter_name, registration.bot_token)
        try:
            self.table.put_item(Item=self._item(registration, parameter_name), ConditionExpression=Attr("pk").not_exists())
        except Exception:
            try:
                self.ssm.delete_parameter(Name=parameter_name)
            except (BotoCoreError, ClientError) as err:
                logger.warning("Discord token rollback failed for %s (%s)", registration.webhook_id, type(err).__name__)
            raise
        return registration

    def get(self, webhook_id: str) -> Registration | None:
        item = self.table.get_item(Key={"pk": self.partition, "sk": webhook_id}).get("Item")
        return self._registration(item) if item and item.get("platform") == "discord" else None

    def list(self, active_only: bool = False) -> list[Registration]:
        query = {"KeyConditionExpression": Key("pk").eq(self.partition)}
        if active_only:
            query["FilterExpression"] = Attr("status").eq("active")
        items = []
        while True:
            response = self.table.query(**query)
            items.extend(response.get("Items", []))
            if "LastEvaluatedKey" not in response:
                break
            query["ExclusiveStartKey"] = response["LastEvaluatedKey"]
        return [self._registration(item) for item in items if item.get("platform") == "discord"]

    def deactivate(self, webhook_id: str) -> None:
        self.table.update_item(
            Key={"pk": self.partition, "sk": webhook_id},
            UpdateExpression="SET #status = :inactive",
            ExpressionAttributeNames={"#status": "status"},
            ExpressionAttributeValues={":inactive": "inactive"},
        )
