import test from 'node:test';
import assert from 'node:assert/strict';
import { buildJavaStarterFiles } from '../src/data/javaTemplates';
import {
  isValidChaincodeName,
  isValidChannelName,
  isValidJavaPackage,
  normalizeChaincodeName,
  normalizeChannelName,
  normalizeJavaPackage,
} from '../src/lib/identifiers';
import { JavaProjectConfig } from '../src/types/fabric';

const DEFAULT_CONFIG: JavaProjectConfig = {
  groupId: 'com.example.fabric',
  packageName: 'com.example.fabric',
  channelName: 'supplychain-channel',
  chaincodeName: 'supplychain-java',
  javaVersion: '17',
};

function file(files: ReturnType<typeof buildJavaStarterFiles>, name: string) {
  const found = files.find((candidate) => candidate.name === name);
  assert.ok(found, `expected generated file ${name}`);
  return found;
}

test('identifier validation accepts valid Java/Fabric names and rejects unsafe ones', () => {
  assert.equal(isValidJavaPackage('com.example.fabric'), true);
  assert.equal(isValidJavaPackage('org.acme_v2.cold_chain'), true);
  for (const bad of ['', 'Com.Example', 'com..example', '.com.example', 'com.example.', 'com.1example', 'com.class', 'com.exa-mple', 'com.example;rm']) {
    assert.equal(isValidJavaPackage(bad), false, `expected invalid Java package: ${bad}`);
  }

  assert.equal(isValidChannelName('supplychain-channel'), true);
  assert.equal(isValidChannelName('cold.chain-2'), true);
  for (const bad of ['', 'Channel', '1channel', '-channel', 'channel-', 'channel.', 'my channel', 'chan_1', 'chan/1']) {
    assert.equal(isValidChannelName(bad), false, `expected invalid channel: ${bad}`);
  }

  assert.equal(isValidChaincodeName('supplychain-java'), true);
  assert.equal(isValidChaincodeName('cold_chain-2'), true);
  for (const bad of ['', 'Chaincode', '1chaincode', 'chaincode-', 'chaincode_', 'my chaincode', 'chaincode.cc', 'chaincode/1']) {
    assert.equal(isValidChaincodeName(bad), false, `expected invalid chaincode: ${bad}`);
  }
});

test('identifier normalizers repair unsafe config values and fall back when empty', () => {
  assert.equal(normalizeJavaPackage('Com.Example.Fabric'), 'com.example.fabric');
  assert.equal(normalizeJavaPackage('123.Bad-Pkg!;rm'), '_123.badpkgrm');
  assert.equal(normalizeJavaPackage('com.class.demo'), 'com.class_.demo');
  assert.equal(normalizeJavaPackage('...', 'org.fallback'), 'org.fallback');

  assert.equal(normalizeChannelName('My Channel!'), 'mychannel');
  assert.equal(normalizeChannelName('123-chan'), 'ch-123-chan');
  assert.equal(normalizeChannelName('bad---'), 'bad');
  assert.equal(normalizeChannelName('!!!', 'fallback-channel'), 'fallback-channel');

  assert.equal(normalizeChaincodeName('My Chaincode!'), 'mychaincode');
  assert.equal(normalizeChaincodeName('9 bad name'), 'cc-9badname');
  assert.equal(normalizeChaincodeName('bad---'), 'bad');
  assert.equal(normalizeChaincodeName('!!!', 'fallback-cc'), 'fallback-cc');
});

test('default config generates the documented 11-file starter kit layout', () => {
  const files = buildJavaStarterFiles(DEFAULT_CONFIG);
  assert.equal(files.length, 11);
  assert.equal(new Set(files.map((f) => f.path)).size, files.length);
  assert.equal(new Set(files.map((f) => f.name)).size, files.length);

  assert.deepEqual(
    files.map((f) => f.path),
    [
      'chaincode/src/main/java/com/example/fabric/chaincode/Asset.java',
      'chaincode/src/main/java/com/example/fabric/chaincode/SupplyChainContract.java',
      'chaincode/build.gradle',
      'chaincode/settings.gradle',
      'api/src/main/java/com/example/fabric/api/FabricLedgerApiApplication.java',
      'api/src/main/java/com/example/fabric/api/FabricGatewayConfig.java',
      'api/src/main/java/com/example/fabric/api/SecurityConfig.java',
      'api/src/main/java/com/example/fabric/api/AssetController.java',
      'api/src/main/resources/application.yml',
      'api/pom.xml',
      'README.md',
    ]
  );
  for (const codeFile of files) {
    assert.ok(codeFile.content.trim().length > 0, `${codeFile.name} should not be empty`);
    assert.ok(codeFile.description.trim().length > 0, `${codeFile.name} needs a description`);
    assert.match(codeFile.folder, /^[A-Z]/);
  }
});

test('generated Java sources expose the RBAC contract, Spring Boot entry point and all six actions', () => {
  const files = buildJavaStarterFiles(DEFAULT_CONFIG);
  const asset = file(files, 'Asset.java').content;
  const contract = file(files, 'SupplyChainContract.java').content;
  const app = file(files, 'FabricLedgerApiApplication.java').content;
  const gateway = file(files, 'FabricGatewayConfig.java').content;
  const security = file(files, 'SecurityConfig.java').content;
  const controller = file(files, 'AssetController.java').content;

  assert.match(asset, /^package com\.example\.fabric\.chaincode;/);
  assert.match(asset, /public final class Asset/);
  assert.match(asset, /@DataType\(\)/);
  assert.match(asset, /minTempC/);
  assert.match(asset, /maxTempC/);

  assert.match(contract, /^package com\.example\.fabric\.chaincode;/);
  assert.match(contract, /@Contract\(/);
  assert.match(contract, /name = "supplychain-java"/);
  assert.match(contract, /public final class SupplyChainContract implements ContractInterface/);
  for (const method of ['createAsset', 'dispatchToCarrier', 'logCheckpoint', 'flagExcursion', 'confirmDelivery', 'recallAsset']) {
    assert.match(contract, new RegExp(`public Asset ${method}\\(`), `missing chaincode method ${method}`);
  }
  // State guards mirror the simulator: strict range, three staged statuses, sticky excursion flag.
  assert.match(contract, /minTempC >= maxTempC/);
  assert.match(contract, /STATUS_MANUFACTURED/);
  assert.match(contract, /STATUS_QUALITY_VERIFIED/);
  assert.match(contract, /STATUS_AWAITING_PICKUP/);
  assert.match(contract, /STATUS_IN_TRANSIT/);
  assert.match(contract, /STATUS_EXCURSION_FLAGGED/);
  assert.match(contract, /STATUS_DELIVERED/);
  assert.match(contract, /STATUS_RECALLED/);
  assert.match(contract, /ACCESS_DENIED_ROLE/);
  assert.match(contract, /ACCESS_DENIED_OWNER/);
  assert.match(contract, /INVALID_STATE/);
  assert.match(contract, /flagExcursion requires LogisticsMSP/);
  assert.match(contract, /getAttributeValue\("role"\)/);
  assert.doesNotMatch(contract, /minTempC > maxTempC/);

  assert.match(app, /^package com\.example\.fabric\.api;/);
  assert.match(app, /@SpringBootApplication/);
  assert.match(app, /public class FabricLedgerApiApplication/);
  assert.match(app, /SpringApplication\.run\(FabricLedgerApiApplication\.class, args\)/);

  assert.match(gateway, /^package com\.example\.fabric\.api;/);
  assert.match(gateway, /Gateway\.newInstance\(\)/);
  assert.match(gateway, /X509Identity/);
  assert.match(gateway, /@Value\("\\?\$\{fabric\.crl-path\}"\)/);
  assert.match(gateway, /X509CRL/);
  assert.match(gateway, /assertNotRevoked\(cert\)/);
  assert.match(security, /^package com\.example\.fabric\.api;/);
  assert.match(security, /@EnableMethodSecurity/);
  assert.match(security, /SecurityFilterChain securityFilterChain/);
  assert.match(security, /httpBasic\(Customizer\.withDefaults\(\)\)/);
  assert.match(security, /anyRequest\(\)\.authenticated\(\)/);
  assert.match(security, /createDelegatingPasswordEncoder\(\)/);
  assert.match(security, /InMemoryUserDetailsManager/);
  assert.match(security, /plaintext is not allowed/);
  assert.match(security, /ACCESS_DENIED_ROLE/);
  assert.match(security, /WWW-Authenticate/);
  assert.equal((controller.match(/@PostMapping/g) ?? []).length, 6);
  assert.equal((controller.match(/@GetMapping/g) ?? []).length, 3);
  assert.equal((controller.match(/@PreAuthorize/g) ?? []).length, 6);
  assert.equal((controller.match(/hasRole\('MANUFACTURER'\)/g) ?? []).length, 3);
  assert.equal((controller.match(/hasRole\('LOGISTICS'\)/g) ?? []).length, 2);
  assert.equal((controller.match(/hasRole\('RETAILER'\)/g) ?? []).length, 2);
  assert.match(controller, /@PreAuthorize\("hasRole\('LOGISTICS'\) or hasRole\('RETAILER'\)"\)/);
  assert.match(controller, /@ExceptionHandler\(GatewayException\.class\)/);
  assert.match(controller, /@ExceptionHandler\(CommitException\.class\)/);
  assert.match(controller, /"createAsset"/);
  assert.match(controller, /"recallAsset"/);
});

test('every @Value placeholder in FabricGatewayConfig and SecurityConfig is defined in application.yml', () => {
  const files = buildJavaStarterFiles(DEFAULT_CONFIG);
  const gateway = file(files, 'FabricGatewayConfig.java').content;
  const security = file(files, 'SecurityConfig.java').content;
  const yaml = file(files, 'application.yml').content;

  const placeholders = [...gateway.matchAll(/@Value\("\\?\$\{([^}]+)\}"\)/g)].map((match) => match[1]);
  assert.deepEqual(placeholders, [
    'fabric.msp-id',
    'fabric.peer-endpoint',
    'fabric.override-auth',
    'fabric.tls-cert-path',
    'fabric.user-cert-path',
    'fabric.private-key-path',
    'fabric.crl-path',
    'fabric.channel-name',
    'fabric.chaincode-name',
  ]);

  for (const key of placeholders) {
    const property = key.replace(/^fabric\./, '');
    assert.match(yaml, new RegExp(`^  ${property}: \\S+`, 'm'), `application.yml is missing ${key}`);
  }

  const securityPlaceholders = [...security.matchAll(/@Value\("\\?\$\{([^}]+)\}"\)/g)].map((match) => match[1]);
  assert.deepEqual(securityPlaceholders, [
    'app.security.username',
    'app.security.password',
    'app.security.role',
  ]);
  for (const key of securityPlaceholders) {
    const property = key.replace(/^app\.security\./, '');
    assert.match(yaml, new RegExp(`^    ${property}: \\S+`, 'm'), `application.yml is missing ${key}`);
  }

  assert.match(yaml, /^  msp-id: ManufacturerMSP$/m);
  assert.match(yaml, /^  peer-endpoint: localhost:7051$/m);
  assert.match(yaml, /^  override-auth: peer0\.manufacturer\.example\.com$/m);
  assert.match(yaml, /^  crl-path: ''$/m);
  assert.match(yaml, /^  channel-name: supplychain-channel$/m);
  assert.match(yaml, /^  chaincode-name: supplychain-java$/m);
  assert.match(yaml, /^  port: 8080$/m);
  assert.match(yaml, /^app:\n  security:\n    username: elena\n    password: "\{bcrypt\}\$2a\$10\$/m);
  assert.match(yaml, /^    role: manufacturer$/m);
});

test('build files are wired for Gradle shadow+installDist, Maven Spring Boot and the four-org README', () => {
  const files = buildJavaStarterFiles(DEFAULT_CONFIG);
  const buildGradle = file(files, 'build.gradle').content;
  const settingsGradle = file(files, 'settings.gradle').content;
  const pom = file(files, 'pom.xml').content;
  const readme = file(files, 'README.md').content;

  assert.match(buildGradle, /id 'java'/);
  assert.match(buildGradle, /id 'application'/);
  assert.match(buildGradle, /id 'com\.gradleup\.shadow' version '8\.3\.11'/);
  assert.match(buildGradle, /group = 'com\.example\.fabric'/);
  assert.match(buildGradle, /sourceCompatibility = JavaVersion\.VERSION_17/);
  assert.match(buildGradle, /mainClass = 'org\.hyperledger\.fabric\.contract\.ContractRouter'/);
  assert.match(buildGradle, /JavaVersion\.VERSION_17/);

  assert.match(settingsGradle, /rootProject\.name = 'supplychain-java'/);

  assert.match(pom, /<groupId>com\.example\.fabric<\/groupId>/);
  assert.match(pom, /<artifactId>spring-boot-maven-plugin<\/artifactId>/);
  assert.match(pom, /<artifactId>spring-boot-starter-security<\/artifactId>/);
  assert.match(pom, /<java\.version>17<\/java\.version>/);
  assert.match(pom, /<version>\$\{fabric-gateway\.version\}<\/version>/);
  assert.match(pom, /<version>\$\{grpc\.version\}<\/version>/);
  assert.doesNotMatch(pom, /\\\$\{/);

  for (const text of [
    'ManufacturerMSP',
    'LogisticsMSP',
    'RetailerMSP',
    'AuditorMSP',
    'role=manufacturer:ecert',
    'role=logistics:ecert',
    'role=retailer:ecert',
    'role=auditor:ecert',
    'supplychain-channel',
    'supplychain-java',
    '/api/shipments',
    'flag-excursion',
    'minTempC < maxTempC',
    'Stock `fabric-samples/test-network` only defines `Org1MSP` and `Org2MSP`',
    'HTTP Basic',
    'APP_SECURITY_PASSWORD',
    'FABRIC_CRL_PATH',
    'No super-admin on the ledger',
    'fabric-ca-client revoke -e',
    'curl -sS -u elena:elena-pw',
  ]) {
    assert.ok(readme.includes(text), `starter README should mention: ${text}`);
  }
});

test('custom Java 21 configuration propagates through every generated file', () => {
  const custom: JavaProjectConfig = {
    groupId: 'org.acme.cold',
    packageName: 'org.acme.cold',
    channelName: 'cold-chain',
    chaincodeName: 'cold-chain-cc',
    javaVersion: '21',
  };
  const files = buildJavaStarterFiles(custom);
  assert.ok(files.some((f) => f.path === 'chaincode/src/main/java/org/acme/cold/chaincode/SupplyChainContract.java'));
  assert.ok(files.some((f) => f.path === 'api/src/main/java/org/acme/cold/api/AssetController.java'));
  assert.ok(files.some((f) => f.path === 'api/src/main/java/org/acme/cold/api/SecurityConfig.java'));

  const contract = file(files, 'SupplyChainContract.java').content;
  const app = file(files, 'FabricLedgerApiApplication.java').content;
  const yaml = file(files, 'application.yml').content;
  const pom = file(files, 'pom.xml').content;
  const buildGradle = file(files, 'build.gradle').content;
  const settingsGradle = file(files, 'settings.gradle').content;
  const readme = file(files, 'README.md').content;

  assert.match(contract, /^package org\.acme\.cold\.chaincode;/);
  assert.match(contract, /name = "cold-chain-cc"/);
  assert.match(app, /^package org\.acme\.cold\.api;/);
  assert.match(yaml, /^  channel-name: cold-chain$/m);
  assert.match(yaml, /^  chaincode-name: cold-chain-cc$/m);
  assert.match(pom, /<groupId>org\.acme\.cold<\/groupId>/);
  assert.match(pom, /<java\.version>21<\/java\.version>/);
  assert.match(buildGradle, /group = 'org\.acme\.cold'/);
  assert.match(buildGradle, /sourceCompatibility = JavaVersion\.VERSION_21/);
  assert.match(buildGradle, /targetCompatibility = JavaVersion\.VERSION_21/);
  assert.match(settingsGradle, /rootProject\.name = 'cold-chain-cc'/);
  assert.ok(readme.includes('cold-chain'));
  assert.ok(readme.includes('cold-chain-cc'));
  assert.ok(readme.includes('Java 21'));
  assert.equal(readme.includes('supplychain-java'), false);
});

test('generator normalizes unsafe config and leaves no unresolved template placeholders', () => {
  const files = buildJavaStarterFiles({
    packageName: '123.Bad-Pkg!;rm -rf',
    groupId: '9 bad group',
    channelName: 'BAD CHANNEL!',
    chaincodeName: '9 bad name!',
    javaVersion: '17',
  });

  const pkg = normalizeJavaPackage('123.Bad-Pkg!;rm -rf');
  const channel = normalizeChannelName('BAD CHANNEL!');
  const chaincode = normalizeChaincodeName('9 bad name!');
  const group = normalizeJavaPackage('9 bad group', pkg);

  assert.equal(pkg, '_123.badpkgrmrf');
  assert.equal(channel, 'badchannel');
  assert.equal(chaincode, 'cc-9badname');
  assert.ok(files.some((f) => f.path.startsWith(`chaincode/src/main/java/${pkg.replace(/\./g, '/')}/`)));
  assert.ok(files.some((f) => f.path.startsWith(`api/src/main/java/${pkg.replace(/\./g, '/')}/`)));

  const allContent = files.map((f) => f.content).join('\n');
  for (const raw of ['Bad-Pkg', 'rm -rf', 'BAD CHANNEL', '9 bad name', '9 bad group']) {
    assert.equal(allContent.includes(raw), false, `unsafe raw input leaked into generated files: ${raw}`);
  }
  for (const placeholder of ['${pkg}', '${pkgPath}', '${ch}', '${cc}', '${javaVer}', '${groupId}', '${group}']) {
    assert.equal(allContent.includes(placeholder), false, `unresolved template placeholder: ${placeholder}`);
  }
  assert.match(file(files, 'SupplyChainContract.java').content, new RegExp(`^package ${pkg.replace(/\./g, '\\.')}\\.chaincode;`));
  assert.match(file(files, 'application.yml').content, new RegExp(`^  channel-name: ${channel}$`, 'm'));
  assert.match(file(files, 'application.yml').content, new RegExp(`^  chaincode-name: ${chaincode}$`, 'm'));
  assert.match(file(files, 'pom.xml').content, new RegExp(`<groupId>${group.replace(/\./g, '\\.')}<\\/groupId>`));
  assert.match(file(files, 'settings.gradle').content, new RegExp(`rootProject\\.name = '${chaincode}'`));
});

test('empty configuration falls back to safe defaults', () => {
  const files = buildJavaStarterFiles({
    packageName: '',
    groupId: '',
    channelName: '',
    chaincodeName: '',
    javaVersion: '17',
  });
  assert.ok(files.some((f) => f.path === 'chaincode/src/main/java/com/example/fabric/chaincode/Asset.java'));
  assert.match(file(files, 'application.yml').content, /^  channel-name: supplychain-channel$/m);
  assert.match(file(files, 'application.yml').content, /^  chaincode-name: supplychain-java$/m);
  assert.match(file(files, 'settings.gradle').content, /rootProject\.name = 'supplychain-java'/);
});
