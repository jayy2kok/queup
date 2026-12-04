# QueUp API (`queup-api`)

Spring Boot 4.2 modular-monolith backend for QueUp. It owns the PostgreSQL schema, the
contract-first REST API generated from the repository-root `openapi.yaml`, and (from Milestone 2)
the auth, business, queue, appointment, notification, and analytics modules.

## Prerequisites

- **JDK 25** (the project compiles with `maven.compiler.release=25`)
- **Maven 3.9+** (or use the bundled Maven wrapper if one is added later)
- PostgreSQL 17 for local runs, or the `db` service from the root `docker-compose.yml`

## Build

```bash
mvn clean package
```

`mvn compile` (and any later lifecycle phase) first runs `openapi-generator-maven-plugin`, which
reads `../openapi.yaml` from the repository root and generates the Spring controller interfaces and
DTOs into `target/generated-sources/openapi`. The contract must exist before the backend compiles.

Style is enforced by Checkstyle (Google Java Style) during `verify`; generated OpenAPI sources are
excluded from the style gate.

```bash
mvn clean compile checkstyle:check test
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

Configuration is environment-driven: `DB_HOST` (default `localhost`), `DB_NAME` (default `queup`),
`DB_USER`, and `DB_PASSWORD`. Flyway runs the migrations in `src/main/resources/db/migration`,
which is intentionally empty until the `V1` schema migration lands in Milestone 2.

## Docker

The Dockerfile is multi-stage (Maven + Temurin 25 builder, Temurin 25 JRE runtime) and must be
built from the **repository root** so the OpenAPI contract is inside the build context:

```bash
docker build -f backend/Dockerfile -t queup-api .
docker run --rm -p 8080:8080 -e DB_HOST=host.docker.internal queup-api
```

## Local toolchain note

This machine currently has only **JDK 17** installed, so `mvn clean compile` cannot run locally
until JDK 25 is available on `JAVA_HOME`. The `maven:3.9-eclipse-temurin-25` builder image in the
Dockerfile supplies JDK 25, so container builds are unaffected.

## Status

Milestone 1 scaffolding only: application entry point, security skeleton (real JWT/OTP filters
arrive in Milestone 2), configuration, Dockerfile, and empty module packages. No entities,
controllers, migrations, or business logic yet.
