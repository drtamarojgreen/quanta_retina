import { t, tn } from '../i18n/i18n.js';
import { TEAM_ROLES, initials, teamRoleLabel } from '../models/tasks.js';
import { el, replaceChildren } from './dom.js';

// The teams dialog: create a team, and (as its owner) rename it, add people by email, change
// their roles, or remove them. Anyone can leave a team.
export class TeamsView {
  constructor(dialog) {
    this.dialog = dialog; this.body = dialog.querySelector('.teams-body'); this.handlers = {};
  }

  bind(handlers) { this.handlers = handlers; }

  show(teams, user) {
    this.render(teams, user);
    if (!this.dialog.open) this.dialog.showModal();
  }

  render(teams, user) {
    const name = el('input', { name: 'newTeamName', required: true, maxlength: '100', placeholder: t('teams.new_name'), 'aria-label': t('teams.new_name') });
    replaceChildren(this.body,
      el('header', { class: 'teams-head' }, el('h2', { id: 'teams-dialog-title' }, t('teams.heading')),
        el('button', { type: 'button', class: 'btn ghost', onclick: () => this.dialog.close() }, t('dialog.close'))),
      el('p', { class: 'hint' }, t('teams.intro')),
      el('form', { class: 'inline-form', onsubmit: event => { event.preventDefault(); this.handlers.onCreate?.(name.value.trim()); } },
        name, el('button', { type: 'submit', class: 'btn primary' }, t('teams.create'))),
      teams.length ? teams.map(team => this.teamCard(team, user)) : el('p', { class: 'muted' }, t('teams.none')));
  }

  teamCard(team, user) {
    const owner = team.myRole === 'OWNER';
    return el('section', { class: 'team-card', dataset: { teamId: team.id } }, el('h3', { 'data-content': '' }, team.name),
      owner ? this.renameForm(team) : null,
      el('p', { class: 'muted' }, `${t('teams.your_role', { role: teamRoleLabel(team.myRole) })} · ${tn('teams.project_count', team.projectCount)}`),
      el('ul', { class: 'member-list', role: 'list', 'aria-label': t('teams.members', { team: team.name }) }, team.members.map(member => this.memberRow(team, member, owner, user))),
      owner ? this.addForm(team) : null);
  }

  renameForm(team) {
    const name = el('input', { name: 'teamName', required: true, maxlength: '100', 'aria-label': t('teams.name') }); name.value = team.name;
    return el('form', { class: 'inline-form team-name', onsubmit: event => { event.preventDefault(); this.handlers.onRename?.(team.id, name.value.trim()); } },
      name, el('button', { type: 'submit', class: 'btn' }, t('teams.rename')));
  }

  memberRow(team, member, owner, user) {
    const self = member.user.id === user?.id;
    let role;
    if (owner) {
      role = el('select', { name: `role-${member.user.id}`, 'aria-label': t('teams.role_of', { email: member.user.email }) }, TEAM_ROLES.map(option => el('option', { value: option.value }, t(option.i18nKey))));
      role.value = member.role;
      role.addEventListener('change', () => this.handlers.onSetRole?.(team.id, member.user.id, role.value));
    } else role = el('span', { class: 'muted' }, teamRoleLabel(member.role));
    const remove = self
      ? el('button', { type: 'button', class: 'btn link danger-link', onclick: () => this.handlers.onRemoveMember?.(team.id, member.user.id, member.user.email) }, t('teams.leave'))
      : owner ? el('button', { type: 'button', class: 'btn link danger-link', onclick: () => this.handlers.onRemoveMember?.(team.id, member.user.id, member.user.email) }, t('common.remove')) : null;
    return el('li', { class: 'member' }, el('span', { class: 'assignee-chip', 'aria-hidden': 'true' }, initials(member.user.email)),
      el('span', { class: 'member-email', 'data-content': '' }, member.user.email), role, remove);
  }

  addForm(team) {
    const email = el('input', { name: 'memberEmail', type: 'email', required: true, placeholder: t('teams.email'), 'aria-label': t('teams.email') });
    const role = el('select', { name: 'memberRole', 'aria-label': t('teams.role') }, TEAM_ROLES.map(option => el('option', { value: option.value }, t(option.i18nKey))));
    role.value = 'EDITOR';
    return el('form', { class: 'inline-form add-member', onsubmit: event => { event.preventDefault(); this.handlers.onAddMember?.(team.id, email.value.trim(), role.value); } },
      email, role, el('button', { type: 'submit', class: 'btn primary' }, t('teams.add')));
  }
}
