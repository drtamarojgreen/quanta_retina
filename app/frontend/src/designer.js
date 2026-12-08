import { ApiClient } from './models/api_client.js';
import { translatePage } from './i18n/i18n.js';
import { ProjectDesigner } from './controllers/editor_controller.js';
import { CanvasView } from './views/canvas_view.js';
import { Tooltip } from './views/dom.js';
import { PageView } from './views/page_view.js';
import { PaletteView } from './views/palette_view.js';
import { PropertiesView } from './views/properties_view.js';
import { TasksView } from './views/tasks_view.js';
import { TeamsView } from './views/teams_view.js';
import { TimelineView } from './views/timeline_view.js';

translatePage();
const tooltip = new Tooltip();
const designer = new ProjectDesigner({
  api: new ApiClient(),
  ui: new PageView(),
  palette: new PaletteView(document.querySelector('#palette'), tooltip),
  canvas: new CanvasView(document.querySelector('#canvas')),
  properties: new PropertiesView(document.querySelector('#properties')),
  timeline: new TimelineView(document.querySelector('#timeline-pane'), tooltip),
  tasks: new TasksView(document.querySelector('#tasks-pane')),
  teams: new TeamsView(document.querySelector('#teams-dialog'))
});
designer.start();

let resizeTimer;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (designer.tab === 'timeline') designer.render(); }, 150); });
