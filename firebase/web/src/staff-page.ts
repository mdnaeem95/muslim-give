import {
  CHECKLIST_POINTS,
  OFFICIAL_CHECKLIST_POINTS,
  STAFF_MESSAGES,
  callStaff,
  describeFailure,
  environmentFor,
  finishEnrolment,
  hasSecondFactor,
  itemsText,
  officialKeyOf,
  parseItemsText,
  readBundled,
  readOfficial,
  readPublished,
  reasonMessage,
  refreshSignIn,
  sendVerificationEmail,
  signIn,
  signInWithCode,
  startEnrolment,
  startsText,
  type CallResult,
  type Failed,
  type NeedsCode,
  type SignedIn,
  type StaffCall,
  type StaffFetch,
} from './staff-core.js';

/** Finds an element the page is known to have; a missing one is a bug in the page, not a state. */
function required<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`missing #${id}`);
  return element;
}

const environment = environmentFor(window.location.hostname);
const send: StaffFetch = (url, init) => fetch(url, init);

const status = required('status', HTMLElement);
const toast = required('toast', HTMLElement);
const signInCard = required('signin-card', HTMLElement);
const signInForm = required('signin-form', HTMLFormElement);
const signInButton = required('signin-button', HTMLButtonElement);
const email = required('email', HTMLInputElement);
const password = required('password', HTMLInputElement);
const codeForm = required('code-form', HTMLFormElement);
const code = required('code', HTMLInputElement);
const codeButton = required('code-button', HTMLButtonElement);
const enrol = required('enrol', HTMLElement);
const verifyButton = required('verify-email', HTMLButtonElement);
const startButton = required('enrol-start', HTMLButtonElement);
const enrolSecret = required('enrol-secret', HTMLElement);
const enrolForm = required('enrol-form', HTMLFormElement);
const enrolCode = required('enrol-code', HTMLInputElement);
const enrolFinishButton = required('enrol-finish', HTMLButtonElement);
const consoleView = required('console', HTMLElement);
const listSelect = required('list', HTMLSelectElement);
const loadButton = required('load', HTMLButtonElement);
const bundledButton = required('load-bundled', HTMLButtonElement);
const loaded = required('loaded', HTMLElement);
const itemsBox = required('items', HTMLTextAreaElement);
const saveButton = required('save', HTMLButtonElement);
const checklist = required('checklist', HTMLElement);
const publishButton = required('publish', HTMLButtonElement);
const rollbackVersion = required('rollback-version', HTMLInputElement);
const rollbackButton = required('rollback', HTMLButtonElement);
const officialCountry = required('official-country', HTMLInputElement);
const officialYear = required('official-year', HTMLInputElement);
const officialLoadButton = required('official-load', HTMLButtonElement);
const officialLoaded = required('official-loaded', HTMLElement);
const officialStarts = required('official-starts', HTMLTextAreaElement);
const officialSource = required('official-source', HTMLInputElement);
const officialReason = required('official-reason', HTMLInputElement);
const officialSaveButton = required('official-save', HTMLButtonElement);
const officialChecklist = required('official-checklist', HTMLElement);
const officialPublishButton = required('official-publish', HTMLButtonElement);
const officialRollbackVersion = required('official-rollback-version', HTMLInputElement);
const officialRollbackButton = required('official-rollback', HTMLButtonElement);

let idToken: string | null = null;
let refreshToken: string | null = null;
let pending: NeedsCode | null = null;
let enrolSession: string | null = null;

/** How long a message stays in the corner. A failure is read slowly, so it stays longer. */
const TOAST_MS = 8_000;
let toastTimer: number | undefined;

/** The message, in the status line and in a corner of the screen, which is always in view. */
function show(message: string): void {
  status.textContent = message;
  toast.textContent = message;
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, TOAST_MS);
}

/** A message that says something is under way: in the status line only, not as a toast. */
function progress(message: string): void {
  status.textContent = message;
}

/**
 * Shows that a press worked: every button is off while the work runs, so nothing is pressed
 * twice, and the one pressed says "Working...". Everything is put back when the work ends.
 */
function busy(button: HTMLButtonElement, work: Promise<unknown>): void {
  const all = Array.from(document.querySelectorAll('button'));
  const label = button.textContent;
  for (const each of all) each.disabled = true;
  button.textContent = 'Working...';
  void work.finally(() => {
    for (const each of all) each.disabled = false;
    button.textContent = label;
  });
}

function showFailure(result: Failed): void {
  show(describeFailure(result));
}

function showResult(result: CallResult, done: string): void {
  if (result.status === 'done') {
    show(result.version === null ? done : `${done} Version ${String(result.version)}.`);
  } else if (result.status === 'refused') {
    show(reasonMessage(result.reason));
  } else {
    showFailure(result);
  }
}

function enter(signedIn: SignedIn): void {
  const token = signedIn.idToken;
  idToken = token;
  refreshToken = signedIn.refreshToken;
  signInCard.hidden = true;
  signInForm.hidden = true;
  codeForm.hidden = true;
  if (hasSecondFactor(token)) {
    enrol.hidden = true;
    consoleView.hidden = false;
    show('Signed in.');
  } else {
    enrol.hidden = false;
    consoleView.hidden = true;
    show('This account has no authenticator yet. Add one below, then sign in again.');
  }
}

function addChecklist(
  into: HTMLElement,
  points: readonly { readonly id: string; readonly label: string }[],
): void {
  for (const point of points) {
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = point.id;
    label.append(box, ` ${point.label}`);
    const row = document.createElement('p');
    row.append(label);
    into.append(row);
  }
}

const checkedIn = (into: HTMLElement): string[] =>
  Array.from(into.querySelectorAll('input'))
    .filter((box) => box.checked)
    .map((box) => box.value);

addChecklist(checklist, CHECKLIST_POINTS);
addChecklist(officialChecklist, OFFICIAL_CHECKLIST_POINTS);

signInForm.addEventListener('submit', (event) => {
  event.preventDefault();
  progress('Signing in...');
  const attempt = signIn(send, environment, email.value.trim(), password.value).then((result) => {
    password.value = '';
    if (result.status === 'signed_in') enter(result);
    else if (result.status === 'needs_code') {
      pending = result;
      signInForm.hidden = true;
      codeForm.hidden = false;
      show('Enter the code from your authenticator app.');
    } else showFailure(result);
  });
  busy(signInButton, attempt);
});

codeForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (pending === null) return;
  const attempt = signInWithCode(send, environment, pending, code.value.trim()).then((result) => {
    code.value = '';
    if (result.status === 'signed_in') enter(result);
    else showFailure(result);
  });
  busy(codeButton, attempt);
});

verifyButton.addEventListener('click', () => {
  if (idToken === null) return;
  busy(
    verifyButton,
    sendVerificationEmail(send, environment, idToken).then((result) => {
      if (result.status === 'done') show('Sent. Open the link in the email, then press Start.');
      else showFailure(result);
    }),
  );
});

startButton.addEventListener('click', () => {
  if (idToken === null) return;
  busy(
    startButton,
    startEnrolment(send, environment, idToken).then((result) => {
      if (result.status === 'started') {
        enrolSession = result.sessionInfo;
        enrolSecret.textContent = result.secret;
        enrolForm.hidden = false;
        show(
          'In your authenticator app choose "enter a setup key" and type the key shown. Then enter its code.',
        );
      } else showFailure(result);
    }),
  );
});

enrolForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (idToken === null || enrolSession === null) return;
  const attempt = finishEnrolment(
    send,
    environment,
    idToken,
    enrolSession,
    enrolCode.value.trim(),
  ).then((result) => {
    enrolCode.value = '';
    if (result.status !== 'done') {
      showFailure(result);
      return;
    }
    idToken = null;
    enrol.hidden = true;
    signInCard.hidden = false;
    signInForm.hidden = false;
    show('The authenticator is added. Sign in again with your password and a code.');
  });
  busy(enrolFinishButton, attempt);
});

function fill(version: number, items: Parameters<typeof itemsText>[0], from: string): void {
  loaded.textContent = `${from}, version ${String(version)}`;
  itemsBox.value = itemsText(items);
}

loadButton.addEventListener('click', () => {
  busy(
    loadButton,
    readPublished(send, environment, listSelect.value).then((result) => {
      if (result.status === 'found') {
        fill(result.version, result.items, 'Published');
        show('Loaded the published list. Edit it, then save a draft.');
      } else if (result.status === 'none') {
        show('Nothing is published for this list yet. Use "Load the list built into the app".');
      } else showFailure(result);
    }),
  );
});

bundledButton.addEventListener('click', () => {
  busy(
    bundledButton,
    readBundled(send, listSelect.value).then((result) => {
      if (result.status === 'found') {
        fill(result.version, result.items, 'Built into the app');
        show('Loaded the list built into the app. Edit it, then save a draft.');
      } else if (result.status === 'failed') showFailure(result);
      else show('That list is not built into the app.');
    }),
  );
});

/**
 * A new ID token for each call. They last an hour, as long as the wait before a draft can be
 * published, so one kept from the sign-in would be over by the time it is needed.
 */
async function freshToken(): Promise<Failed | string> {
  if (refreshToken === null) return { status: 'failed', failure: 'sign_in_ended' };
  const result = await refreshSignIn(send, environment, refreshToken);
  if (result.status !== 'signed_in') return result;
  idToken = result.idToken;
  refreshToken = result.refreshToken;
  return result.idToken;
}

function call(button: HTMLButtonElement, name: StaffCall, data: object, done: string): void {
  if (idToken === null) {
    show(STAFF_MESSAGES.sign_in_ended);
    return;
  }
  progress('Working...');
  busy(
    button,
    freshToken().then(async (token) => {
      if (typeof token !== 'string') {
        showFailure(token);
        return;
      }
      showResult(await callStaff(send, environment, token, name, data), done);
    }),
  );
}

saveButton.addEventListener('click', () => {
  call(
    saveButton,
    'saveReferenceDraft',
    { listId: listSelect.value, items: parseItemsText(itemsBox.value) },
    'Draft saved. Publishing opens in 15 minutes.',
  );
});

publishButton.addEventListener('click', () => {
  call(
    publishButton,
    'publishReferenceList',
    { listId: listSelect.value, confirmations: checkedIn(checklist) },
    'Published.',
  );
});

rollbackButton.addEventListener('click', () => {
  call(
    rollbackButton,
    'rollbackReferenceList',
    { listId: listSelect.value, toVersion: Number(rollbackVersion.value) },
    'Rolled back.',
  );
});

const officialKey = (): string => officialKeyOf(officialCountry.value, officialYear.value);

officialLoadButton.addEventListener('click', () => {
  busy(
    officialLoadButton,
    readOfficial(send, environment, officialKey()).then((result) => {
      if (result.status === 'found') {
        officialLoaded.textContent = `Published, version ${String(result.version)}`;
        officialStarts.value = startsText(result.monthStarts);
        officialSource.value = result.source;
        show('Loaded the published dates. Change a month or add the next, then save a draft.');
      } else if (result.status === 'none') {
        officialLoaded.textContent = '';
        show('Nothing is published for this country and year yet.');
      } else showFailure(result);
    }),
  );
});

officialSaveButton.addEventListener('click', () => {
  call(
    officialSaveButton,
    'saveOfficialDraft',
    {
      key: officialKey(),
      monthStarts: parseItemsText(officialStarts.value),
      source: officialSource.value,
      overrideReason: officialReason.value,
    },
    'Draft saved. Publishing opens in 15 minutes.',
  );
});

officialPublishButton.addEventListener('click', () => {
  call(
    officialPublishButton,
    'publishOfficialDates',
    { key: officialKey(), confirmations: checkedIn(officialChecklist) },
    'Published.',
  );
});

officialRollbackButton.addEventListener('click', () => {
  call(
    officialRollbackButton,
    'rollbackOfficialDates',
    { key: officialKey(), toVersion: Number(officialRollbackVersion.value) },
    'Rolled back.',
  );
});
