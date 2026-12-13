import {
  deleteFromWeb,
  environmentFor,
  WEB_MESSAGES,
  type FetchLike,
} from './delete-account-core.js';

/** Finds an element the page is known to have; a missing one is a bug in the page, not a state. */
function required<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`missing #${id}`);
  return element as T;
}

const form = required<HTMLFormElement>('delete-form');
const email = required<HTMLInputElement>('email');
const password = required<HTMLInputElement>('password');
const button = required<HTMLButtonElement>('delete-button');
const status = required<HTMLElement>('status');

const environment = environmentFor(window.location.hostname);
const send: FetchLike = (url, init) => fetch(url, init);

form.addEventListener('submit', (event) => {
  event.preventDefault();
  button.disabled = true;
  status.textContent = 'Deleting...';
  void deleteFromWeb(send, environment, email.value.trim(), password.value).then((result) => {
    password.value = '';
    if (result.status === 'deleted') {
      form.hidden = true;
      status.textContent = WEB_MESSAGES.deleted;
      return;
    }
    button.disabled = false;
    status.textContent = WEB_MESSAGES[result.failure];
  });
});
