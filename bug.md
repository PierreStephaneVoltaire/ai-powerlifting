# Unrelated Bugs Observed

- **2026-12-05 03:52:38Z (`GET /api/custom-frames` → 500):** `powerlifting-app-backend` logged `AccessDeniedException` — role `nolift-powerlifting-app-backend` is not authorized to perform `dynamodb:Query` on `arn:aws:dynamodb:ca-central-1:429310424269:table/if-powerlifting-custom-frames`.
