import {
  CHECKLIST_POINTS,
  STAFF_MESSAGES,
  callStaff,
  environmentFor,
  finishEnrolment,
  hasSecondFactor,
  itemsText,
  parseItemsText,
  readBundled,
  readPublished,
  reasonMessage,
  sendVerificationEmail,
  signIn,
  signInWithCode,
  startEnrolment,
  type CallResult,
  type Failed,
  type NeedsCode,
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
const signInForm = required('signin-form', HTMLFormElement);
const email = required('email', HTMLInputElement);
const password = required('password', HTMLInputElement);
const codeForm = required('code-form', HTMLFormElement);
const code = required('code', HTMLInputElement);
const enrol = required('enrol', HTMLElement);
const verifyButton = required('verify-email', HTMLButtonElement);
const startButton = required('enrol-start', HTMLButtonElement);
const enrolSecret = required('enrol-secret', HTMLElement);
const enrolForm = required('enrol-form', HTMLFormElement);
const enrolCode = required('enrol-code', HTMLInputElement);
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

let idToken: string | null = null;
let pending: NeedsCode | null = null;
let enrolSession: string | null = null;

function show(message: string): void {
  status.textContent = message;
}

function showFailure(result: Failed): void {
  show(STAFF_MESSAGES[result.failure]);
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

function enter(token: string): void {
  idToken = token;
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

for (const point of CHECKLIST_POINTS) {
  const label = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.value = point.id;
  label.append(box, ` ${point.label}`);
  const row = document.createElement('p');
  row.append(label);
  checklist.append(row);
}

const checkedPoints = (): string[] =>
  Array.from(checklist.querySelectorAll('input'))
    .filter((box) => box.checked)
    .map((box) => box.value);

signInForm.addEventListener('submit', (event) => {
  event.preventDefault();
  show('Signing in...');
  void signIn(send, environment, email.value.trim(), password.value).then((result) => {
    password.value = '';
    if (result.status === 'signed_in') enter(result.idToken);
    else if (result.status === 'needs_code') {
      pending = result;
      signInForm.hidden = true;
      codeForm.hidden = false;
      show('Enter the code from your authenticator app.');
    } else showFailure(result);
  });
});

codeForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (pending === null) return;
  void signInWithCode(send, environment, pending, code.value.trim()).then((result) => {
    code.value = '';
    if (result.status === 'signed_in') enter(result.idToken);
    else showFailure(result);
  });
});

verifyButton.addEventListener('click', () => {
  if (idToken === null) return;
  void sendVerificationEmail(send, environment, idToken).then((result) => {
    if (result.status === 'done') show('Sent. Open the link in the email, then press Start.');
    else showFailure(result);
  });
});

startButton.addEventListener('click', () => {
  if (idToken === null) return;
  void startEnrolment(send, environment, idToken).then((result) => {
    if (result.status === 'started') {
      enrolSession = result.sessionInfo;
      enrolSecret.textContent = result.secret;
      enrolForm.hidden = false;
      show(
        'In your authenticator app choose "enter a setup key" and type the key shown. Then enter its code.',
      );
    } else showFailure(result);
  });
});

enrolForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (idToken === null || enrolSession === null) return;
  void finishEnrolment(send, environment, idToken, enrolSession, enrolCode.value.trim()).then(
    (result) => {
      enrolCode.value = '';
      if (result.status !== 'done') {
        showFailure(result);
        return;
      }
      idToken = null;
      enrol.hidden = true;
      signInForm.hidden = false;
      show('The authenticator is added. Sign in again with your password and a code.');
    },
  );
});

function fill(version: number, items: Parameters<typeof itemsText>[0], from: string): void {
  loaded.textContent = `${from}, version ${String(version)}`;
  itemsBox.value = itemsText(items);
}

loadButton.addEventListener('click', () => {
  void readPublished(send, environment, listSelect.value).then((result) => {
    if (result.status === 'found') {
      fill(result.version, result.items, 'Published');
      show('Loaded the published list. Edit it, then save a draft.');
    } else if (result.status === 'none') {
      show('Nothing is published for this list yet. Use "Load the list built into the app".');
    } else showFailure(result);
  });
});

bundledButton.addEventListener('click', () => {
  void readBundled(send, listSelect.value).then((result) => {
    if (result.status === 'found') {
      fill(result.version, result.items, 'Built into the app');
      show('Loaded the list built into the app. Edit it, then save a draft.');
    } else if (result.status === 'failed') showFailure(result);
    else show('That list is not built into the app.');
  });
});

function call(
  name: 'saveReferenceDraft' | 'publishReferenceList' | 'rollbackReferenceList',
  data: object,
  done: string,
): void {
  if (idToken === null) {
    show(STAFF_MESSAGES.sign_in_ended);
    return;
  }
  show('Working...');
  void callStaff(send, environment, idToken, name, data).then((result) => {
    showResult(result, done);
  });
}

saveButton.addEventListener('click', () => {
  call(
    'saveReferenceDraft',
    { listId: listSelect.value, items: parseItemsText(itemsBox.value) },
    'Draft saved. Publishing opens in an hour.',
  );
});

publishButton.addEventListener('click', () => {
  call(
    'publishReferenceList',
    { listId: listSelect.value, confirmations: checkedPoints() },
    'Published.',
  );
});

rollbackButton.addEventListener('click', () => {
  call(
    'rollbackReferenceList',
    { listId: listSelect.value, toVersion: Number(rollbackVersion.value) },
    'Rolled back.',
  );
});
