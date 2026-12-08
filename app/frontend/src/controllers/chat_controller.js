import { t } from '../i18n/i18n.js';

const errorDetail = error => error?.detail || error?.message || t('chat.unknown_error');

// Coordinates the chat view with the API: sign-in, rooms, polling, and message edits.
export class ChatController {
  constructor({ api, session, view, timers = globalThis, dialogs = globalThis, logger = console, pollMs = 3000 }) {
    Object.assign(this, { api, session, view, timers, dialogs, logger, pollMs });
    this.user = null; this.rooms = []; this.selectedRoom = null; this.messages = [];
    this.editingMessage = null; this.search = ''; this.pollHandle = null; this.fetchSeq = 0;
  }

  start() {
    this.view.bind({
      onLogin: userCode => this.login(userCode),
      onRegister: (username, token) => this.register(username, token),
      onLogout: () => this.logout(),
      onSelectRoom: roomId => this.selectRoom(roomId),
      onSearch: term => this.setSearch(term),
      onSubmitMessage: text => this.submitMessage(text),
      onEdit: messageId => this.startEdit(messageId),
      onCancelEdit: () => this.cancelEdit(),
      onDelete: messageId => this.deleteMessage(messageId)
    });
    const saved = this.session.user;
    return saved?.token ? this.enterChat(saved) : this.view.showLogin();
  }

  async login(userCode) {
    try {
      const user = await this.api.login(userCode);
      this.session.save(user);
      await this.enterChat(user);
    } catch {
      this.view.showLoginError(t('chat.invalid_code'));
    }
  }

  async register(username, registrationToken) {
    try {
      const user = await this.api.registerUser(username, registrationToken);
      this.view.showRegistered(user.user_code);
    } catch (error) {
      this.view.showRegisterError(error?.detail || t('chat.registration_failed'));
    }
  }

  async enterChat(user) {
    this.user = user; this.rooms = []; this.selectedRoom = null; this.messages = []; this.editingMessage = null; this.search = '';
    this.view.showChat(user);
    await this.loadRooms();
    this.startPolling();
  }

  logout() {
    this.stopPolling();
    this.session.clear();
    this.user = null; this.selectedRoom = null; this.messages = []; this.editingMessage = null;
    this.view.showLogin();
  }

  async loadRooms() {
    try {
      this.rooms = await this.api.getRooms();
      this.view.renderRooms(this.rooms, this.selectedRoom?.id);
      if (this.rooms.length > 0) await this.selectRoom(this.rooms[0].id);
    } catch (error) {
      this.logger.error('Failed to fetch rooms', error);
      if (error?.status === 401) this.logout();
    }
  }

  async selectRoom(roomId) {
    const room = this.rooms.find(item => item.id === roomId);
    if (!room) return;
    this.selectedRoom = room;
    this.view.renderRooms(this.rooms, room.id);
    this.view.renderRoomTitle(room.name);
    await this.fetchMessages();
  }

  async setSearch(term) {
    this.search = term;
    await this.fetchMessages();
  }

  // Responses that arrive after a newer request was issued are dropped, so a slow
  // poll or an earlier search keystroke cannot overwrite fresher results.
  async fetchMessages() {
    if (!this.user || !this.selectedRoom) return;
    const seq = ++this.fetchSeq;
    const roomId = this.selectedRoom.id;
    try {
      const messages = await this.api.getMessages(roomId, this.search);
      if (seq !== this.fetchSeq || !this.user) return;
      this.messages = messages;
      this.view.renderMessages(messages, this.user.user_id);
    } catch (error) {
      this.logger.error('Failed to fetch messages', error);
    }
  }

  startPolling() {
    this.stopPolling();
    if (this.user) this.pollHandle = this.timers.setInterval(() => this.fetchMessages(), this.pollMs);
  }

  stopPolling() {
    if (this.pollHandle !== null) this.timers.clearInterval(this.pollHandle);
    this.pollHandle = null;
  }

  async submitMessage(text) {
    if (!text.trim()) return;
    try {
      if (this.editingMessage) {
        await this.api.updateMessage(this.editingMessage.id, text);
        this.editingMessage = null;
        this.view.setEditing(null);
      } else {
        if (!this.selectedRoom) return;
        await this.api.sendMessage(this.selectedRoom.id, text);
        this.view.clearMessageInput();
      }
      await this.fetchMessages();
    } catch (error) {
      this.dialogs.alert(t('chat.send_failed', { reason: errorDetail(error) }));
    }
  }

  startEdit(messageId) {
    this.editingMessage = this.messages.find(message => message.id === messageId) || null;
    this.view.setEditing(this.editingMessage);
  }

  cancelEdit() {
    this.editingMessage = null;
    this.view.setEditing(null);
  }

  async deleteMessage(messageId) {
    if (!this.dialogs.confirm(t('chat.confirm_delete'))) return;
    try {
      await this.api.deleteMessage(messageId);
      if (this.editingMessage?.id === messageId) this.cancelEdit();
      await this.fetchMessages();
    } catch (error) {
      this.dialogs.alert(t('chat.delete_failed', { reason: errorDetail(error) }));
    }
  }
}
