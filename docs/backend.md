# QueUp API (`queup-api`)

Spring Boot 4.2 modular-monolith backend for QueUp. It owns the PostgreSQL schema, the
contract-first REST API generated from the repository-root `openapi.yaml`, and the auth, business,
queue, appointment, notification, and analytics modules.

## Prerequisites

- **JDK 25** (the project compiles with `maven.compiler.release=25`)
- **Maven 3.9+** (or use the bundled Maven wrapper if one is added later)
- PostgreSQL 17 for local runs, or the `db` service from the root `docker-compose.yml`

## Build

Run these commands from the `backend/` directory:

```bash
mvn clean package
```

`mvn compile` (and any later lifecycle phase) first runs `openapi-generator-maven-plugin`, which
reads `../openapi.yaml` from the repository root and generates the Spring controller interfaces and
DTOs into `target/generated-sources/openapi`. The contract must exist before the backend compiles.

[Google Java Style](https://checkstyle.sourceforge.io/google-style.html) is mandatory for every
authored Java file (main and test) and is enforced by Checkstyle as a hard gate during `validate`,
so any `mvn` lifecycle command fails on a violation. The ruleset is vendored at
`../backend/config/checkstyle/google_checks.xml`; suppressions live in
`../backend/config/checkstyle/checkstyle-suppressions.xml` and are limited to generated build
output.

```bash
# Style only (fast feedback)
mvn checkstyle:check

# Full gate: style + compile + tests + package
mvn clean verify
```

## Run

```bash
# Against the default configuration in application.yml
mvn spring-boot:run

# With local development overrides (application-local.yml)
mvn spring-boot:run -Dspring-boot.run.profiles=local
```

The API listens on port `8080` with servlet context path `/api/v1`, so endpoints are reached at,
for example, `http://localhost:8080/api/v1/businesses` and the health probe at
`http://localhost:8080/api/v1/actuator/health`.

### Interactive API documentation (Swagger UI)

Springdoc serves a Swagger UI wired to the repo-root `openapi.yaml` contract (bundled into the
jar as `/static/openapi.yaml` by the Maven build), so the full contract is browsable:

- `http://localhost:8080/api/v1/swagger-ui.html` — direct
- `http://localhost:5173/api/v1/swagger-ui.html` — through the frontend nginx proxy
- `http://localhost:8080/api/v1/openapi.yaml` — the contract file itself
- `http://localhost:8080/api/v1/v3/api-docs` — springdoc's annotation-scanned doc.

The API docs surface is public only when enabled; the `prod` profile disables Swagger/OpenAPI
exposure so the contract is never exposed to the internet in production.

Configuration is environment-driven: `DB_HOST` (default `localhost`), `DB_NAME` (default `queup`),
`DB_USER`, and `DB_PASSWORD`. Flyway runs the migrations in
`../backend/src/main/resources/db/migration` (V1 schema + V2 business OTP auth).

## Docker

The Dockerfile is multi-stage (Maven + Temurin 25 builder, Temurin 25 JRE runtime) and must be
built from the **repository root** so the OpenAPI contract is inside the build context:

```bash
docker build -f backend/Dockerfile -t queup-api .
docker run --rm -p 8080:8080 -e DB_HOST=host.docker.internal queup-api
```

## Local toolchain note

JDK 25 is installed at `C:\Program Files\Java\jdk-25` and is the project's compile target.
A fresh terminal may still resolve `java` to the older JDK 17 if `jdk-17...\bin` sits earlier
on `PATH`; ensure `C:\Program Files\Java\jdk-25\bin` is on `PATH` (and/or `JAVA_HOME` points
at JDK 25) before running Maven locally. The `maven:3.9-eclipse-temurin-25` builder image in
the Dockerfile supplies JDK 25 for container builds.

## Module layout

- **auth** — customer phone OTP login (30-day `HttpOnly` cookie + Bearer JWT), business passwordless
  OTP auth, rate limiting, and profile updates (`PUT /auth/me`).
- **business** — onboarding, QR slug generation, public directory search, geo-fence config.
- **queue** — multi-queue token lifecycle (`SELECT ... FOR UPDATE` daily sequences), SSE snapshots.
- **appointment** — slots, booking, staff day list, check-in conversion to tokens.
- **notification** — `SmsTransport` seam, dev/mock provider, per-token/event deduplication.
- **analytics** — daily served/skipped counts and average wait time.
