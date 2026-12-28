import json
import re
import unittest
from pathlib import Path

DEPLOY = Path(__file__).resolve().parents[2] / "deploy"
K8S = DEPLOY / "terraform/k8s"


class NoLiftOAuthTest(unittest.TestCase):
    def setUp(self):
        config = (K8S / "app/litellm_mcp.tf").read_text()
        block = re.search(r"litellm_facade_mcp_servers\s*=\s*\{\s*nolift\s*=\s*\{(.*?)\n    \}", config, re.S)
        self.assertIsNotNone(block)
        self.server = dict(re.findall(r"^\s*(\w+)\s*=\s*(.+)$", block[1], re.M))
        self.mutations = (K8S / "argocd/mutations.tf").read_text()
        self.provider = (K8S / "core/mcp_identity.tf").read_text().split('resource "authentik_application"')[0]

    def test_bridge_uses_public_client_and_per_user_grant(self):
        self.assertEqual(self.server["auth_type"], '"oauth_delegate"')
        self.assertEqual(self.server["dcr_bridge"], "true")
        self.assertEqual(json.loads(self.server["access_groups"]), ["nolift-mcp"])
        self.assertEqual(self.server["client_id"], '"nolift-mcp"')
        self.assertRegex(self.provider, r'client_id\s*=\s*"nolift-mcp"')
        self.assertRegex(self.provider, r'client_type\s*=\s*"public"')
        self.assertEqual(self.server["issuer"], '"https://${var.auth_domain}/application/o/nolift-mcp/"')
        self.assertRegex(self.mutations, r"mcp_authentik_issuer\s*=\s*" + re.escape(self.server["issuer"]))
        self.assertCountEqual(
            json.loads(self.server["scopes"]),
            ["openid", "profile", "email", "offline_access", "groups", "roles", "powerlifting_identity"],
        )
        static_credentials = {"client_secret", "auth_value", "authentication_token", "static_headers"}
        self.assertEqual(static_credentials.intersection(self.server), set())
        self.assertNotIn("authorization", self.server.get("extra_headers", "").lower())

    def test_named_resource_and_callback_origins(self):
        self.assertRegex(self.mutations, r'mcp_resource_url\s*=\s*"https://\$\{var.llm_domain\}/mcp/nolift"')
        self.assertRegex(
            self.provider,
            r'matching_mode\s*=\s*"strict"\s+url\s*=\s*"https://\$\{var.llm_domain\}/callback"'
            r'\s+redirect_uri_type\s*=\s*"authorization"',
        )
        deployment = (DEPLOY / "argocd/litellm/litellm.yaml").read_text()
        origins = re.findall(r"- name: MCP_TRUSTED_REDIRECT_ORIGINS\s+value: (.+)", deployment)
        self.assertEqual(origins, ["nolift:private:chat_url"])
        self.assertRegex(self.mutations, r'\bchat_url\s*=\s*"https://\$\{local.chat_domain\}"')
