# Bug Log

## KEDA PostgreSQL scaler permission denied

- Date found: 2026-12-20
- Failure: The KEDA operator repeatedly reports `postgresql_scaler could not query postgreSQL: ERROR: permission denied for table turns (SQLSTATE 42501)` for several ScaledObjects, including `pl-program` and `pl-sessions`.
- Scope: KEDA PostgreSQL scaler authorization. No causal link to the slow NoLift page loads is established.
- Next step: Inspect the scaler database role and its grants separately from the page-load investigation.

## lobechat container startup failure

- Date found: 2026-12-20
- Failure: Unrelated `lobechat` events show container `BackOff` and startup probe `connection refused` at `10:19:29–10:19:33`. The KEDA HTTP interceptor reported its endpoints ready at `10:19:38`.
- Scope: `lobechat` startup only. No causal link to the NoLift page-load incident is established.
- Next step: Inspect the `lobechat` container logs and startup probe separately.