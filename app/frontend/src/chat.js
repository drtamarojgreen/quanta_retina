import { ChatApiClient } from './models/chat_api_client.js';
import { translatePage } from './i18n/i18n.js';
import { ChatSession } from './models/chat_session.js';
import { ChatController } from './controllers/chat_controller.js';
import { ChatView } from './views/chat_view.js';

translatePage();
const session = new ChatSession();
const api = new ChatApiClient({ getToken: () => session.token });
const view = new ChatView(document.querySelector('#chat-app'));
new ChatController({ api, session, view }).start();
