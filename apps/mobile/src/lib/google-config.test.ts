import { googleWebClientId } from './google-config';

describe('googleWebClientId', () => {
  it('reads the ID from the app config extras', () => {
    expect(googleWebClientId({ googleWebClientId: '123-abc.apps.googleusercontent.com' })).toBe(
      '123-abc.apps.googleusercontent.com',
    );
  });

  it('is null when there is no usable ID, so no Google button is offered', () => {
    expect(googleWebClientId(undefined)).toBeNull();
    expect(googleWebClientId(null)).toBeNull();
    expect(googleWebClientId('text')).toBeNull();
    expect(googleWebClientId({})).toBeNull();
    expect(googleWebClientId({ googleWebClientId: '' })).toBeNull();
    expect(googleWebClientId({ googleWebClientId: 42 })).toBeNull();
    expect(googleWebClientId({ googleWebClientId: null })).toBeNull();
  });
});
