package org.bouncycastle.jce.provider;

import java.security.Provider;

/**
 * Browser only: stands in for bcprov's provider, which Robolectric's AndroidTestEnvironment builds in
 * its static initializer and installs as security provider 1 in case a test uses crypto. Building the
 * real one registers thousands of algorithms and costs 14 s on CheerpJ, cold — a quarter of the
 * renderer's boot. Rendering islands needs no crypto, so this provider is named "BC" and offers
 * nothing: a lookup falls through to the JDK's own providers.
 */
public final class BouncyCastleProvider extends Provider {
  public static final String PROVIDER_NAME = "BC";

  public BouncyCastleProvider() {
    super(PROVIDER_NAME, "0", "motu: an empty stand-in for BouncyCastle (browser renderer)");
  }
}
