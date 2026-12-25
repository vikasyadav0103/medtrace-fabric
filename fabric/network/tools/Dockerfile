# Fabric CLI toolbox for the bootstrap scripts. fabric-tools already ships peer,
# configtxgen, cryptogen, osnadmin and jq; add fabric-ca-client from the matching
# Fabric CA image (same 2.5 release family).
FROM hyperledger/fabric-ca:1.5.13 AS ca
FROM hyperledger/fabric-tools:2.5.15
COPY --from=ca /usr/local/bin/fabric-ca-client /usr/local/bin/fabric-ca-client
