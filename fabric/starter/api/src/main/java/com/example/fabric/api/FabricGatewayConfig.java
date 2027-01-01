package com.example.fabric.api;

import io.grpc.ChannelCredentials;
import io.grpc.Grpc;
import io.grpc.ManagedChannel;
import io.grpc.TlsChannelCredentials;
import org.hyperledger.fabric.client.Contract;
import org.hyperledger.fabric.client.Gateway;
import org.hyperledger.fabric.client.identity.Identities;
import org.hyperledger.fabric.client.identity.Identity;
import org.hyperledger.fabric.client.identity.Signer;
import org.hyperledger.fabric.client.identity.Signers;
import org.hyperledger.fabric.client.identity.X509Identity;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.io.IOException;
import java.io.InputStream;
import java.io.Reader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.InvalidKeyException;
import java.security.PrivateKey;
import java.security.cert.CRLException;
import java.security.cert.CertificateException;
import java.security.cert.CertificateFactory;
import java.security.cert.X509CRL;
import java.security.cert.X509Certificate;
import java.util.concurrent.TimeUnit;

@Configuration
public class FabricGatewayConfig {

    @Value("${fabric.msp-id}") private String mspId;
    @Value("${fabric.peer-endpoint}") private String peerEndpoint;
    @Value("${fabric.override-auth}") private String overrideAuth;
    @Value("${fabric.tls-cert-path}") private String tlsCertPath;
    @Value("${fabric.user-cert-path}") private String userCertPath;
    @Value("${fabric.private-key-path}") private String privateKeyPath;
    @Value("${fabric.crl-path}") private String crlPath;
    @Value("${fabric.channel-name}") private String channelName;
    @Value("${fabric.chaincode-name}") private String chaincodeName;

    @Bean(destroyMethod = "shutdownNow")
    public ManagedChannel grpcChannel() throws IOException {
        ChannelCredentials credentials = TlsChannelCredentials.newBuilder()
                .trustManager(Path.of(tlsCertPath).toFile())
                .build();
        return Grpc.newChannelBuilder(peerEndpoint, credentials)
                .overrideAuthority(overrideAuth)
                .build();
    }

    @Bean(destroyMethod = "close")
    public Gateway fabricGateway(ManagedChannel channel)
            throws IOException, CertificateException, CRLException, InvalidKeyException {
        try (Reader certReader = Files.newBufferedReader(Path.of(userCertPath));
             Reader keyReader = Files.newBufferedReader(Path.of(privateKeyPath))) {
            X509Certificate cert = Identities.readX509Certificate(certReader);
            PrivateKey key = Identities.readPrivateKey(keyReader);
            assertNotRevoked(cert);
            Identity identity = new X509Identity(mspId, cert);
            Signer signer = Signers.newPrivateKeySigner(key);

            return Gateway.newInstance()
                    .identity(identity)
                    .signer(signer)
                    .connection(channel)
                    .evaluateOptions(opt -> opt.withDeadlineAfter(5, TimeUnit.SECONDS))
                    .endorseOptions(opt -> opt.withDeadlineAfter(15, TimeUnit.SECONDS))
                    .connect();
        }
    }

    private void assertNotRevoked(X509Certificate cert) throws IOException, CertificateException, CRLException {
        if (crlPath == null || crlPath.isBlank()) {
            return;
        }
        Path path = Path.of(crlPath);
        if (!Files.isRegularFile(path)) {
            throw new CertificateException("Configured Fabric CRL file not found: " + crlPath);
        }
        try (InputStream in = Files.newInputStream(path)) {
            X509CRL crl = (X509CRL) CertificateFactory.getInstance("X.509").generateCRL(in);
            if (crl.isRevoked(cert)) {
                throw new CertificateException("Configured Fabric identity certificate is revoked in CRL: " + crlPath);
            }
        }
    }

    @Bean
    public Contract supplyChainContract(Gateway gateway) {
        return gateway.getNetwork(channelName).getContract(chaincodeName);
    }
}
