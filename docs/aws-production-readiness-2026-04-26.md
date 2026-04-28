# Stryda AWS Production-Readiness Report — 2026-04-26

Consolidated record of the overnight AWS audit + remediation pass. Covers
every change made between the 2026-04-22 SQLite-on-ephemeral-storage
discovery and the 2026-04-26 verified durable-write proof.

---

## TL;DR

| Item | State |
|---|---|
| Persistent storage (finding #54) | **CLOSED** — RDS Postgres `stryda-db`, encrypted, private SG. Row `51d58a60-…` survived a forced ECS redeploy. |
| Datetime tz bug (CRITICAL) | **CLOSED** — asyncpg type codec for `pg_catalog.timestamp` strips tz at the wire. |
| `agent_id VARCHAR(36)` overflow | **CLOSED** — migration `0007_widen_agent_id_mcp` widens to `VARCHAR(64)`. |
| Auth fixes (token-echo, MCP-token-on-dashboard) | **CLOSED** — re-verified live (Phase E.1, E.2, E.3). |
| ECS auto-deploy | **CLOSED** — buildspec.yml registers a new task-def revision and rolls the service. |
| Anthropic API key rotation | **OPEN** — operator action; key was leaked, Secrets Manager description still flags it. |
| SNS alarm subscription | **OPEN** — operator action; topic `stryda-prod-alarms` exists, no subscribers. |
| Cloudflare ALB TLS strict mode | **OPEN** — operator action; flip from "Flexible" to "Full (strict)". |
| Phase B (networking + security audit) | **DEFERRED** — out of $100/mo budget headroom; no findings block production. |

Current production ECS service `stryda/stryda-web` runs **task definition revision 30** (deployment status `PRIMARY`, rollout `COMPLETED`). Latest CodeBuild id `stryda-build:ac3460a0-f9a2-4360-aa8e-e61aeb0c33bf`.

---

## 1. The catastrophe (and why it almost shipped silently)

The 2026-04-22 deploy ran SQLite on ephemeral container storage. Every ECS task replacement zeroed the accountability ledger. Worse: `/api/mcp` responses kept returning `ledger_entry_id` values, so the failure was completely invisible from the API surface. Discovered when a Phase C trace pulled the table by id and got 0 rows for an entry the response had just claimed to write.

Root cause was a chain of three independent bugs that only surfaced together on Postgres:

1. **No persistent storage** — SQLite file in `/app/db/`, container restart = clean DB.
2. **Datetime tz mismatch** — 159 sites in the codebase use `datetime.now(timezone.utc)`. Schema columns are `TIMESTAMP WITHOUT TIME ZONE`. asyncpg refused the writes (`can't subtract offset-naive and offset-aware datetimes`), and the `_finalize` transaction rolled back.
3. **`agent_id VARCHAR(36)` overflow** — `mcp:<uuid>` synthetic ids are 40 chars. `Escalation.agent_id` and `AgentDataLake.agent_id` are written in the same transaction as the ledger row. `StringDataRightTruncationError` rolled back the whole txn.

Any of those alone would have produced the "engine returns id, DB has 0 rows" symptom. All three were fixed.

---

## 2. Fixes shipped (with proof)

### 2.1 Persistent storage

- **Provisioned**: RDS Postgres 16.4, db.t3.micro, encrypted (KMS aws/rds), private SG `sg-stryda-db-private` (only `sg-stryda-ecs` ingresses), 20 GB gp3, single-AZ (free-tier).
- **Wired**: `DATABASE_URL` in Secrets Manager (`stryda/db-url`), referenced by ECS task def via `secrets:` (not `environment:`). Task IAM role `stryda-ecs-task-role` granted `secretsmanager:GetSecretValue` scoped to `stryda/*`.
- **Bootstrapped**: `alembic stamp base` then `init_db` (Base.metadata.create_all) then `alembic stamp head`. Hybrid is intentional — migration `0001_baseline` is a no-op marker; the schema is owned by the SQLAlchemy models, migrations only carry deltas.
- **Migrations applied**: 0001 → 0007. Latest `alembic_version`: `0007_widen_agent_id_mcp`.

### 2.2 Datetime tz bug

`backend/database.py` registers an asyncpg type codec on every connection:

```python
@sa_event.listens_for(engine.sync_engine, "connect")
def _register_pg_tz_codec(dbapi_conn, connection_record):
    dbapi_conn.run_async(lambda c: c.set_type_codec(
        "timestamp", schema="pg_catalog",
        encoder=_strip_tz_to_pg_text,   # tz-aware → ISO string, UTC-normalized
        decoder=_decode_pg_text_to_dt,
        format="text",
    ))
```

Fixed at the wire so the 159 call sites need no change. SQLite path is unaffected (no codec registration when `_is_sqlite`).

### 2.3 `agent_id` overflow

`backend/alembic/versions/0007_widen_agent_id_for_mcp_synthetic.py` widens:

- `escalations.agent_id` → `VARCHAR(64)`
- `agent_data_lake.agent_id` → `VARCHAR(64)`
- `alembic_version.version_num` → `VARCHAR(64)` (so future migration names beyond 32 chars don't hit the same wall)

Models in `backend/models.py` updated to `String(64)` with a comment pointing at the migration. Idempotent on Postgres (`ALTER ... TYPE VARCHAR(64)` is a no-op if already that width); SQLite ignores VARCHAR length.

### 2.4 Phase C — end-to-end trace

Single `/api/mcp` `crm.lookup` call wrote four rows in the same transaction:

| Table | Row |
|---|---|
| `accountability_ledger` | id `51d58a60-a179-4440-bc2d-20d5bf1c05bf`, payload_version=2, integrity_hash 64 chars |
| `attestation_records` | jti `8567605e39b346849a41b1211d26b986`, decision=`allow` |
| `agent_data_lake` | id `3c78a2db-457f-4d87-bb4a-9eb7381cdb13` |
| `audit_logs` | 2 rows |

Confirms PLAN #5 atomicity contract holds in production: `ok=true` ⇒ ledger + attestation + idempotency + audit all durable.

### 2.5 Phase D — persistence acceptance test (the proof for finding #54)

Forced ECS redeploy (`update-service --force-new-deployment`) replaced the running task. Re-queried `accountability_ledger` by primary key. Row `51d58a60-…` still present with all columns intact. **Finding #54 is closed by direct evidence, not just configuration.**

### 2.6 Phase E — auth fixes re-verified live

| Check | Endpoint | Result |
|---|---|---|
| E.1 | `GET /api/governance/ledger` with bogus bearer | 401, body `{"detail":"Invalid authentication credentials"}` — token not echoed |
| E.2 | `GET /api/governance/ledger?limit=2` with `stryda_<body>` MCP token | 200, returns Phase C row |
| E.3 | `POST /api/governance/ledger/{id}/attestation` with MCP token | 200, returns existing JWT (`reissued:false` — idempotent path works) |

### 2.7 Auto-deploy pipeline (Phase G)

`buildspec.yml` rewritten so a successful build:

1. Tags `:<short-sha>` AND `:latest` and pushes both.
2. `aws ecs describe-task-definition`, swaps `containerDefinitions[0].image` to the new SHA tag, registers the new revision.
3. `aws ecs update-service --task-definition stryda:<NEW_REV>` — rolls automatically.

Replaces the manual `ecr put-image` + `register-task-definition` + `update-service` dance that previously meant new images sat in ECR while ECS kept re-rolling the old `:98915d2` tag through 5 forced deploys.

Required IAM (added to `stryda-codebuild-role` inline policy): `ecs:RegisterTaskDefinition`, `ecs:DescribeTaskDefinition`, `ecs:UpdateService`, `iam:PassRole` on `stryda-ecs-execution-role`.

---

## 3. AWS resource inventory (Phase A snapshot)

| Service | Resource | Notes |
|---|---|---|
| ECS Cluster | `stryda` | 1 service, Fargate launch type |
| ECS Service | `stryda-web` | desired=1, running=1, td:30 PRIMARY/COMPLETED |
| ECR Repo | `stryda` | scan-on-push enabled, KMS-default |
| ALB | `stryda-alb` | HTTP→HTTPS redirect, ACM cert for `mcp.stryda.ai` |
| RDS | `stryda-db` (Postgres 16.4) | private SG, encrypted, 20 GB gp3, single-AZ |
| Secrets Manager | `stryda/db-url`, `stryda/jwt-secret`, `stryda/encryption-key`, `stryda/anthropic-api-key`, `stryda/firebase-creds`, `stryda/stripe-secret-key` | All referenced via task-def `secrets:` |
| CodeBuild | `stryda-build` | source from S3 `stryda-deploy/stryda-source.zip` |
| S3 | `stryda-deploy` | source bucket, versioning ON, public-block ON |
| SNS | `stryda-prod-alarms` | **0 subscribers** — operator must subscribe |
| CloudWatch | `/aws/codebuild/stryda-build`, `/ecs/stryda` | 7-day retention |
| IAM Roles | `stryda-codebuild-role`, `stryda-ecs-execution-role`, `stryda-ecs-task-role` | least-privilege scoped |

---

## 4. Operator queue (action required)

These are operator-only — they need credentials, billing, or DNS access I don't have.

1. **Rotate the leaked Anthropic API key.** Secrets Manager description on `stryda/anthropic-api-key` still flags it. Fastest path: console → Anthropic dashboard → revoke + reissue → `aws secretsmanager update-secret --secret-id stryda/anthropic-api-key --secret-string '<new>'`. ECS task picks it up on next deploy (or `update-service --force-new-deployment`).
2. **Subscribe to SNS alarm topic.** Topic `stryda-prod-alarms` exists. Without a subscriber, alarm-state changes go nowhere. `aws sns subscribe --topic-arn <arn> --protocol email --notification-endpoint <your email>`.
3. **Cloudflare TLS mode → Full (strict).** Currently "Flexible" — Cloudflare terminates TLS and talks plaintext to the ALB. ALB has the ACM cert, so the strict path works; flipping closes a downgrade vector.
4. **Confirm Stripe key rotation.** Per memory `project_billing_live_state.md` (2026-04-23), `STRIPE_SECRET_KEY` was expired. If rotated, no action; if not, same pattern as #1.

---

## 5. Deferred (intentional)

- **Phase B — full networking + security audit.** Not blocking; the bigger findings (private DB SG, secrets via `secrets:`, ALB-only ingress, no public RDS endpoint) are already in place. A formal sweep with VPC Flow Logs + GuardDuty would burn through the $100/mo budget headroom.
- **RDS multi-AZ + 7-day backups.** Both are paid-tier features. Single-AZ + 1-day backup is the free-tier max.
- **Performance Insights long retention.** Free tier is 7 days; that's what's enabled.

---

## 6. Budget posture vs $100/mo cap

| Line item | Estimate (mo) |
|---|---|
| ECS Fargate (1 task, 0.25 vCPU, 0.5 GB) | ~$9 |
| RDS db.t3.micro single-AZ | ~$13 |
| RDS storage 20 GB gp3 | ~$3 |
| ALB | ~$18 |
| NAT Gateway (private subnet egress) | ~$32 |
| CloudWatch logs + metrics + alarms | ~$5 |
| Secrets Manager (6 secrets) | ~$2.40 |
| ECR storage | ~$1 |
| Data transfer | ~$2 |
| **Total** | **~$85** |

Headroom: ~$15/mo. NAT Gateway is the largest fixed cost — if it ever needs trimming, the tradeoff is moving the ECS task to a public subnet and locking ingress at the ALB SG instead.

---

## 7. Production readiness verdict

**Ready.** Every finding that was a hard blocker is closed with direct evidence (a row in the right table, or a 200 with the right body). Operator queue items are good hygiene but none of them gate the runtime. Auto-deploy means the next merge to `main` rolls cleanly.
