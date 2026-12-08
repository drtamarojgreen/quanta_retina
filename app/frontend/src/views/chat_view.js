import { t } from '../i18n/i18n.js';
import { el } from './dom.js';

function field(id, label, input) {
  input.id = id;
  return el('div', { class: 'field' }, el('label', { for: id }, label), input);
}

// Renders the chat UI. All user content is inserted as text, never as HTML.
export class ChatView {
  constructor(root) { this.root = root; this.handlers = {}; this.messagesSignature = null; }

  bind(handlers) { this.handlers = handlers; }

  // ---- Sign-in / registration -------------------------------------------------

  showLogin(state = {}) { this.renderAuth('login', state); }

  showLoginError(error) { this.renderAuth('login', { error, userCode: this.authInputs?.userCode?.value ?? '' }); }

  showRegisterError(error) {
    this.renderAuth('register', { error, username: this.authInputs?.username?.value ?? '', regToken: this.authInputs?.regToken?.value ?? '' });
  }

  showRegistered(userCode) { this.renderAuth('login', { userCode, success: t('chat.registered', { code: userCode }) }); }

  renderAuth(mode, { error = '', success = '', userCode = '', username = '', regToken = '' } = {}) {
    this.chat = null;
    const body = mode === 'register' ? this.registerForm({ error, username, regToken }) : this.loginForm({ error, success, userCode });
    this.root.replaceChildren(el('div', { class: 'auth-screen' }, el('div', { class: 'auth-card' }, el('h1', { class: 'auth-title' }, t('chat.title')), body)));
    this.root.querySelector('input')?.focus();
  }

  loginForm({ error, success, userCode }) {
    const input = el('input', { type: 'text', placeholder: t('chat.code_placeholder'), autocomplete: 'off', required: true });
    input.value = userCode;
    this.authInputs = { userCode: input };
    return el('form', {
      class: 'auth-form',
      onsubmit: event => { event.preventDefault(); this.handlers.onLogin?.(input.value.trim()); }
    },
      field('userCode', t('chat.enter_code'), input),
      error && el('p', { class: 'form-error', role: 'alert' }, error),
      success && el('p', { class: 'form-success', role: 'status' }, success),
      el('div', { class: 'auth-actions' },
        el('button', { type: 'submit', class: 'btn-primary' }, t('chat.login')),
        el('button', { type: 'button', class: 'btn-link', onclick: () => this.renderAuth('register') }, t('chat.no_code'))));
  }

  registerForm({ error, username, regToken }) {
    const nameInput = el('input', { type: 'text', autocomplete: 'username', required: true });
    const tokenInput = el('input', { type: 'password', autocomplete: 'off', required: true });
    nameInput.value = username; tokenInput.value = regToken;
    this.authInputs = { username: nameInput, regToken: tokenInput };
    return el('form', {
      class: 'auth-form',
      onsubmit: event => { event.preventDefault(); this.handlers.onRegister?.(nameInput.value.trim(), tokenInput.value.trim()); }
    },
      el('h2', { class: 'auth-subtitle' }, t('chat.register_heading')),
      field('username', t('chat.username'), nameInput),
      field('regToken', t('chat.registration_token'), tokenInput),
      error && el('p', { class: 'form-error', role: 'alert' }, error),
      el('div', { class: 'auth-actions' },
        el('button', { type: 'submit', class: 'btn-primary' }, t('chat.register')),
        el('button', { type: 'button', class: 'btn-link', onclick: () => this.renderAuth('login') }, t('chat.back_to_login'))));
  }

  // ---- Chat room --------------------------------------------------------------

  showChat(user) {
    this.authInputs = null; this.messagesSignature = null;
    const roomList = el('nav', { class: 'room-list', 'aria-label': t('chat.rooms'), onclick: event => {
      const button = event.target.closest('[data-room-id]');
      if (button) this.handlers.onSelectRoom?.(button.dataset.roomId);
    } });
    const roomTitle = el('h2', { class: 'room-title', 'data-content': '' }, `# ${t('chat.loading')}`);
    const search = el('input', { type: 'search', class: 'search-input', placeholder: t('chat.search'), 'aria-label': t('chat.search'),
      oninput: () => this.handlers.onSearch?.(search.value) });
    const messageList = el('div', { class: 'message-list', onclick: event => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      if (button.dataset.action === 'edit') this.handlers.onEdit?.(button.dataset.messageId);
      if (button.dataset.action === 'delete') this.handlers.onDelete?.(button.dataset.messageId);
    } });
    const messageInput = el('input', { type: 'text', class: 'composer-input', placeholder: t('chat.type_message'), 'aria-label': t('chat.message') });
    const submitButton = el('button', { type: 'submit', class: 'composer-send' }, t('chat.send'));
    const cancelButton = el('button', { type: 'button', class: 'composer-cancel', hidden: true, onclick: () => this.handlers.onCancelEdit?.() }, t('common.cancel'));
    const composer = el('form', { class: 'composer', onsubmit: event => {
      event.preventDefault();
      if (messageInput.value.trim()) this.handlers.onSubmitMessage?.(messageInput.value);
    } }, messageInput, submitButton, cancelButton);

    this.chat = { roomList, roomTitle, search, messageList, messageInput, submitButton, cancelButton };
    this.root.replaceChildren(el('div', { class: 'chat-layout' },
      el('aside', { class: 'sidebar' },
        el('div', { class: 'sidebar-title' }, t('chat.rooms')),
        roomList,
        el('div', { class: 'sidebar-footer' },
          el('div', { class: 'sidebar-label' }, t('chat.logged_in_as')),
          el('div', { class: 'sidebar-user', 'data-content': '' }, user.username),
          el('button', { type: 'button', class: 'btn-logout', onclick: () => this.handlers.onLogout?.() }, t('chat.logout')))),
      el('main', { class: 'chat-main' },
        el('header', { class: 'chat-header' }, roomTitle, search),
        messageList,
        composer)));
  }

  renderRooms(rooms, selectedId) {
    if (!this.chat) return;
    this.chat.roomList.replaceChildren(...rooms.map(room => el('button', {
      type: 'button', class: `room-button${room.id === selectedId ? ' active' : ''}`, 'data-room-id': room.id, 'data-content': '',
      'aria-current': room.id === selectedId ? 'true' : null
    }, `# ${room.name}`)));
  }

  renderRoomTitle(name) { if (this.chat) this.chat.roomTitle.textContent = `# ${name || t('chat.loading')}`; }

  renderMessages(messages, currentUserId) {
    if (!this.chat) return;
    const signature = JSON.stringify([currentUserId, messages]);
    if (signature === this.messagesSignature) return; // polling returned nothing new
    this.messagesSignature = signature;

    const list = this.chat.messageList;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    list.replaceChildren(...messages.map(message => {
      const own = message.user_id === currentUserId;
      return el('div', { class: `message-row ${own ? 'own' : 'other'}` },
        el('div', { class: 'bubble' },
          el('div', { class: 'bubble-meta' },
            el('span', { class: 'bubble-author', 'data-content': '' }, message.author_name ?? ''),
            el('time', { class: 'bubble-time', datetime: message.created_at }, new Date(message.created_at).toLocaleTimeString())),
          el('p', { class: 'bubble-text', 'data-content': '' }, message.message),
          own && el('div', { class: 'bubble-actions' },
            el('button', { type: 'button', 'data-action': 'edit', 'data-message-id': message.id }, t('common.edit')),
            el('button', { type: 'button', class: 'danger', 'data-action': 'delete', 'data-message-id': message.id }, t('common.delete')))));
    }));
    if (nearBottom) list.scrollTop = list.scrollHeight;
  }

  setEditing(message) {
    if (!this.chat) return;
    const { messageInput, submitButton, cancelButton } = this.chat;
    messageInput.value = message ? message.message : '';
    messageInput.placeholder = message ? t('chat.edit_message') : t('chat.type_message');
    submitButton.textContent = message ? t('chat.update') : t('chat.send');
    cancelButton.hidden = !message;
    messageInput.focus();
  }

  clearMessageInput() { if (this.chat) this.chat.messageInput.value = ''; }
}
