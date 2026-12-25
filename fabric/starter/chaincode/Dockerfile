# syntax=docker/dockerfile:1
# Builds the FabricLedger shadow JAR and runs the generated Java contract as a
# Chaincode-as-a-Service (CCAAS) gRPC server. The peer connects to port 9999.
FROM gradle:8.10.2-jdk17 AS build
WORKDIR /src
COPY build.gradle settings.gradle ./
COPY src ./src
RUN gradle --no-daemon --console=plain shadowJar

FROM eclipse-temurin:17-jre
WORKDIR /app
COPY --from=build /src/build/libs/chaincode.jar /app/chaincode.jar
EXPOSE 9999
ENTRYPOINT ["java", "-jar", "/app/chaincode.jar"]
