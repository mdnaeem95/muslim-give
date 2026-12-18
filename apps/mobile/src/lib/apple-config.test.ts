import { appleSignInEnabled } from './apple-config';

describe('appleSignInEnabled', () => {
  it('is on only when the app config says exactly true', () => {
    expect(appleSignInEnabled({ appleSignIn: true })).toBe(true);
  });

  it('is off for anything else, so no Apple button is offered', () => {
    expect(appleSignInEnabled(undefined)).toBe(false);
    expect(appleSignInEnabled(null)).toBe(false);
    expect(appleSignInEnabled('true')).toBe(false);
    expect(appleSignInEnabled({})).toBe(false);
    expect(appleSignInEnabled({ appleSignIn: false })).toBe(false);
    expect(appleSignInEnabled({ appleSignIn: 'yes' })).toBe(false);
  });
});
