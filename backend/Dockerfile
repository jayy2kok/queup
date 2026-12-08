# syntax=docker/dockerfile:1

# The Maven build reads the contract at ../openapi.yaml (relative to backend/pom.xml), so this
# Dockerfile must be built with the REPOSITORY ROOT as its build context:
#   docker build -f backend/Dockerfile -t queup-api .
# A compose service therefore needs: context: .  /  dockerfile: backend/Dockerfile

# Stage 1: build the executable jar. The Maven image provides JDK 25.
FROM maven:3.9-eclipse-temurin-25 AS builder
WORKDIR /workspace

COPY backend/pom.xml backend/pom.xml
# The mandatory Google Java Style gate lives here and runs during `package`.
COPY backend/config backend/config
COPY openapi.yaml openapi.yaml

# Pre-resolve Maven dependencies/plugins so source-only changes reuse this layer.
RUN mvn -B -f backend/pom.xml dependency:go-offline

COPY backend/src backend/src

RUN mvn -B -f backend/pom.xml clean package -DskipTests

# Stage 2: minimal Java 25 runtime. curl is installed only for the Compose
# healthcheck probe (eclipse-temurin:25-jre is ubuntu 24.04 and ships neither
# wget nor curl by default).
FROM eclipse-temurin:25-jre
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --shell /usr/sbin/nologin queup
WORKDIR /app
COPY --from=builder /workspace/backend/target/queup-api-*.jar /app/app.jar

# Run unprivileged: the container only serves HTTP and opens the DB connection.
USER queup

EXPOSE 8080
# Honor the container cgroup memory limit (Coolify) and allow JAVA_OPTS overrides.
ENTRYPOINT ["sh", "-c", "exec java -XX:MaxRAMPercentage=75.0 ${JAVA_OPTS:-} -jar /app/app.jar"]
