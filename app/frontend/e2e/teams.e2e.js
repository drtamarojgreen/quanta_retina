import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, signIn, uniqueEmail } from './helpers.js';

// Ana and Ben each in their own browser session, sharing a project through a team.
let ctx; let ana; let ben;
const ANA = uniqueEmail('ana'); const BEN = uniqueEmail('ben');
const PROJECT = `Shared clinic ${Date.now()}`;
const TEAM = `Clinic team ${Date.now()}`;

before(async () => { ctx = await launch(); ana = await ctx.newPage(); ben = await ctx.newPage(); });
after(async () => { await ctx?.browser.close(); });

test('Ana and Ben sign up; Ana creates a project', async () => {
  await signIn(ben, BEN, 'ben-password', { create: true });
  await signIn(ana, ANA, 'ana-password', { create: true });
  await ana.fill('.inline-form input', PROJECT); await ana.click('.inline-form button');
  await ana.waitForSelector(`#project-label:has-text("${PROJECT}")`);
});

test('Ana makes a team, adds Ben as an editor, and shares the project with it', async () => {
  await ana.click('#teams-button');
  const dialog = ana.locator('#teams-dialog');
  await dialog.locator('[name=newTeamName]').fill(TEAM);
  await dialog.locator('button:has-text("Create team")').click();
  await dialog.locator(`.team-card:has-text("${TEAM}") [name=memberEmail]`).fill(BEN);
  await dialog.locator(`.team-card:has-text("${TEAM}") .add-member button`).click();
  await dialog.locator(`.team-card:has-text("${TEAM}") .member:has-text("${BEN}")`).waitFor();
  assert.equal(await dialog.locator(`.team-card:has-text("${TEAM}") .member:has-text("${BEN}") select`).inputValue(), 'EDITOR');
  await dialog.locator('button:has-text("Close")').click();
  await ana.selectOption('#properties [name=projectTeam]', { label: TEAM });
  await ana.waitForSelector(`#message:has-text("The project now belongs to ${TEAM}")`);
  assert.deepEqual(await ana.locator('#properties .member-list li span[data-content]').allTextContents(), [ANA, BEN]);
});

test('Ben opens the shared project as an editor', async () => {
  await ben.reload(); await ben.waitForSelector('.palette-item');
  await ben.selectOption('#project-list', { label: `${PROJECT} · ${TEAM}` });
  await ben.waitForSelector(`#project-label:has-text("${PROJECT}")`);
  await ben.waitForSelector('#properties :text("Your role: Editor")');
});

test('Ana plans a task; Ben sees it appear without reloading', async () => {
  await ana.click('.palette-item[data-type-key=researcher]');
  await ana.waitForSelector('#properties [name=taskStatus]');
  await ana.fill('#properties [name=title]', 'Patient intake'); await ana.press('#properties [name=title]', 'Tab');
  await ana.waitForSelector('#properties h2:has-text("Patient intake")');
  await ana.selectOption('#properties [name=taskStatus]', 'IN_PROGRESS');
  await ana.waitForSelector('.workflow-node:has-text("Patient intake") .status-chip:has-text("In progress")');
  await ana.selectOption('#properties [name=taskPriority]', 'URGENT');
  await ana.waitForSelector('.workflow-node:has-text("Patient intake") .priority-chip:has-text("Urgent")');
  await ana.selectOption('#properties [name=assigneeId]', { label: BEN });
  await ana.waitForSelector('.workflow-node:has-text("Patient intake") .assignee-chip');
  await ana.fill('#properties [name=tags]', 'Phase 1, Intake desk'); await ana.press('#properties [name=tags]', 'Tab');
  await ana.waitForSelector('.workflow-node:has-text("Patient intake") .tag-chip:has-text("Intake desk")');

  const card = ben.locator('.workflow-node:has-text("Patient intake")');
  await card.locator('.tag-chip:has-text("Intake desk")').waitFor({ timeout: 20_000 });
  assert.equal(await card.locator('.status-chip').textContent(), 'In progress');
  assert.equal(await card.locator('.priority-chip').textContent(), 'Urgent');
  assert.deepEqual(await card.locator('.tag-chip').allTextContents(), ['Phase 1', 'Intake desk']);
  await ben.waitForSelector(`#message:has-text("${ANA} made")`);
  await ben.waitForSelector(`#properties .activity-list li:has-text("added element")`);
});

test('Ben changes the task; Ana sees his change', async () => {
  await ben.locator('.workflow-node:has-text("Patient intake")').click();
  await ben.waitForSelector('#properties [name=taskStatus]');
  await ben.selectOption('#properties [name=taskStatus]', 'BLOCKED');
  await ben.fill('#properties [name=taskNotes]', 'Waiting for the clinic\'s room plan.'); await ben.press('#properties [name=taskNotes]', 'Tab');
  await ben.waitForSelector('.workflow-node:has-text("Patient intake") .status-chip:has-text("Blocked")');
  await ana.waitForSelector('.workflow-node:has-text("Patient intake") .status-chip:has-text("Blocked")', { timeout: 20_000 });
  await ana.waitForSelector('#properties [name=taskNotes]');
  await ana.waitForFunction(() => document.querySelector('#properties [name=taskNotes]')?.value === 'Waiting for the clinic\'s room plan.', null, { timeout: 20_000 });
});

test('Ben finds the task assigned to him in the task list, across projects, and opens it', async () => {
  await ben.click('[data-tab=tasks]');
  await ben.waitForSelector('.task-filters');
  await ben.check('.task-filters [name=assignedToMe]');
  await ben.waitForSelector('.task-table .task-open:has-text("Patient intake")');
  assert.equal(await ben.locator('.task-count').textContent(), '1 task');
  const row = ben.locator('.task-table tbody tr').first();
  const [projectCell, status, priority, assignee, dates, tags] = await row.locator('td').allTextContents();
  assert.deepEqual([projectCell, status, priority, dates, tags], [PROJECT, 'Blocked', 'Urgent', 'Not scheduled', 'Phase 1Intake desk']);
  assert.ok(assignee.endsWith(` ${BEN}`), `assignee cell: ${assignee}`);
  await ben.fill('.task-filters [name=tagNames]', 'intake DESK'); await ben.click('.task-filters button[type=submit]');
  await ben.waitForSelector('.task-count:has-text("1 task")');
  await row.locator('.task-open').click();
  await ben.waitForSelector('#properties h2:has-text("Patient intake")');
  assert.equal(await ben.locator('[data-tab=graph]').getAttribute('aria-selected'), 'true');
});

test('made a viewer, Ben can read the project but not change it', async () => {
  await ana.click('#teams-button');
  await ana.locator(`#teams-dialog .team-card:has-text("${TEAM}") .member:has-text("${BEN}") select`).selectOption('VIEWER');
  await ana.waitForFunction(([team, email]) => [...document.querySelectorAll('#teams-dialog .team-card')].find(card => card.textContent.includes(team))
    ?.querySelector(`.member select[aria-label="Role of ${email}"]`)?.value === 'VIEWER', [TEAM, BEN]);
  await ana.locator('#teams-dialog button:has-text("Close")').click();

  await ben.reload(); await ben.waitForSelector('.palette-item');
  await ben.selectOption('#project-list', { label: `${PROJECT} · ${TEAM}` });
  await ben.waitForSelector('#properties .read-only-note');
  assert.equal(await ben.locator('.palette-item').first().isDisabled(), true);
  await ben.locator('.workflow-node:has-text("Patient intake")').click();
  await ben.waitForSelector('#properties h2:has-text("Patient intake")');
  assert.equal(await ben.locator('#properties [name=taskStatus]').isDisabled(), true);
});

test('no console errors were logged', () => assert.deepEqual(ctx.consoleErrors, []));
