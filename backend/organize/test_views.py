"""Archive and manual ordering for native MiniMax Code session IDs."""

from __future__ import annotations

import json
from unittest import mock

from django.test import RequestFactory, TestCase

from organize import views
from organize.models import ItemState


UUID = "12345678-1234-4234-8234-123456789abc"
MCODE = "mvs_6ff7f847b35f43c990541227b7b9fc46"


class OrganizeSessionIdTests(TestCase):
    def setUp(self) -> None:
        self.rf = RequestFactory()

    def post(self, view, payload: dict) -> object:
        request = self.rf.post("/api/organize/" + view.__name__, data=json.dumps(payload),
                               content_type="application/json")
        with mock.patch("riesz.http._auth_problem", return_value=None):
            return view(request)

    @staticmethod
    def payload(response) -> dict:
        return json.loads(response.content)

    def test_mcode_session_can_be_archived_and_unarchived(self) -> None:
        archived = self.post(views.archive, {"kind": "session", "key": MCODE})
        self.assertEqual(archived.status_code, 200)
        self.assertEqual(self.payload(archived), {"kind": "session", "key": MCODE, "archived": True})
        row = ItemState.objects.get(kind="session", key=MCODE)
        self.assertIsNotNone(row.archived_at)

        unarchived = self.post(views.archive, {"kind": "session", "key": MCODE, "archived": False})
        self.assertEqual(unarchived.status_code, 200)
        row.refresh_from_db()
        self.assertIsNone(row.archived_at)

    def test_uuid_session_still_archives_and_unarchives(self) -> None:
        archived = self.post(views.archive, {"kind": "session", "key": UUID})
        self.assertEqual(archived.status_code, 200)
        self.assertIsNotNone(ItemState.objects.get(kind="session", key=UUID).archived_at)

        unarchived = self.post(views.archive, {"kind": "session", "key": UUID, "archived": False})
        self.assertEqual(unarchived.status_code, 200)
        self.assertIsNone(ItemState.objects.get(kind="session", key=UUID).archived_at)

    def test_mixed_uuid_and_mcode_ids_can_be_ordered(self) -> None:
        response = self.post(views.order, {"kind": "session", "keys": [UUID, MCODE]})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.payload(response), {"kind": "session", "count": 2})
        rows = {row.key: row.position for row in ItemState.objects.filter(kind="session")}
        self.assertEqual(rows, {UUID: 0, MCODE: 1})

    def test_invalid_mcode_shapes_are_rejected(self) -> None:
        invalid = [
            "mvs_" + "a" * 31,
            "mvs_" + "a" * 33,
            "mvs_" + "g" * 32,
            "MVS_" + "a" * 32,
            "mvs_" + "A" * 32,
            MCODE + "/items",
            "../" + MCODE,
        ]
        for key in invalid:
            with self.subTest(key=key):
                response = self.post(views.archive, {"kind": "session", "key": key})
                self.assertEqual(response.status_code, 400)
        self.assertEqual(ItemState.objects.count(), 0)

    def test_invalid_order_is_rejected_without_partial_writes(self) -> None:
        row = ItemState.objects.create(kind="session", key=UUID, position=7)
        response = self.post(views.order, {"kind": "session", "keys": [UUID, "mvs_not-a-session"]})
        self.assertEqual(response.status_code, 400)
        row.refresh_from_db()
        self.assertEqual(row.position, 7)
        self.assertEqual(ItemState.objects.count(), 1)
