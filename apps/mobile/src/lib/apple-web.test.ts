import { APPLE_RETURN_URL, appleAuthorizeUrl, appleWebConfig, parseAppleReturn } from './apple-web';

const config = {
  servicesId: 'sg.example.app.signin',
  callbackUrl: 'https://example.test/appleAuthCallback',
};

describe('appleWebConfig', () => {
  it('reads the Services ID and callback address', () => {
    expect(appleWebConfig({ appleWeb: config })).toEqual(config);
  });

  it('is null when anything is missing or not what it should be', () => {
    expect(appleWebConfig(undefined)).toBeNull();
    expect(appleWebConfig(null)).toBeNull();
    expect(appleWebConfig({})).toBeNull();
    expect(appleWebConfig({ appleWeb: null })).toBeNull();
    expect(appleWebConfig({ appleWeb: 'x' })).toBeNull();
    expect(appleWebConfig({ appleWeb: { callbackUrl: config.callbackUrl } })).toBeNull();
    expect(appleWebConfig({ appleWeb: { ...config, servicesId: '' } })).toBeNull();
    expect(appleWebConfig({ appleWeb: { servicesId: 'x' } })).toBeNull();
    expect(
      appleWebConfig({ appleWeb: { ...config, callbackUrl: 'http://example.test/x' } }),
    ).toBeNull();
  });
});

describe('appleAuthorizeUrl', () => {
  it('asks for the email, a code and a token, posted back to the callback', () => {
    const url = appleAuthorizeUrl(config, { state: 's t&1', nonce: 'abc' });
    expect(url).toBe(
      'https://appleid.apple.com/auth/authorize?client_id=sg.example.app.signin' +
        '&redirect_uri=https%3A%2F%2Fexample.test%2FappleAuthCallback' +
        '&response_type=code%20id_token&response_mode=form_post&scope=email' +
        '&state=s%20t%261&nonce=abc',
    );
  });
});

describe('parseAppleReturn', () => {
  const base = `${APPLE_RETURN_URL}?`;

  it('reads the code and token when the state is the one the app made', () => {
    expect(parseAppleReturn(`${base}state=s1&code=c.1&id_token=a.b-c`, 's1')).toEqual({
      status: 'ok',
      code: 'c.1',
      idToken: 'a.b-c',
    });
  });

  it('decodes escapes and plus signs, and ignores a fragment', () => {
    expect(parseAppleReturn(`${base}state=a%26b&code=c+d&id_token=t#frag`, 'a&b')).toEqual({
      status: 'ok',
      code: 'c d',
      idToken: 't',
    });
  });

  it("says cancelled when the person closed Apple's page, failed for any other error", () => {
    expect(parseAppleReturn(`${base}state=s1&error=user_cancelled_authorize`, 's1')).toEqual({
      status: 'cancelled',
    });
    expect(parseAppleReturn(`${base}state=s1&error=invalid_request`, 's1')).toEqual({
      status: 'failed',
    });
  });

  it('says failed for a wrong or missing state, a missing code or token, or a broken link', () => {
    const failed = { status: 'failed' };
    expect(parseAppleReturn(`${base}state=other&code=c&id_token=t`, 's1')).toEqual(failed);
    expect(parseAppleReturn(`${base}code=c&id_token=t`, 's1')).toEqual(failed);
    expect(parseAppleReturn(`${base}state=s1&code=c`, 's1')).toEqual(failed);
    expect(parseAppleReturn(`${base}state=s1&id_token=t`, 's1')).toEqual(failed);
    expect(parseAppleReturn(APPLE_RETURN_URL, 's1')).toEqual(failed);
    expect(parseAppleReturn(`${base}state=s1&code=%E0%A4%A&id_token=t`, 's1')).toEqual(failed);
  });

  it('tolerates a field with no value', () => {
    expect(parseAppleReturn(`${base}state=s1&flag&code=c&id_token=t`, 's1')).toEqual({
      status: 'ok',
      code: 'c',
      idToken: 't',
    });
  });
});
