require "rails_helper"

RSpec.describe "Teams, task details, and tags", type: :request do
  let!(:ana) { create(:user, email: "ana@example.test") }
  let!(:ben) { create(:user, email: "ben@example.test") }
  let!(:cy) { create(:user, email: "cy@example.test") }
  let!(:outsider) { create(:user, email: "out@example.test") }
  let!(:human) { create(:node_type, key: "researcher", label: "Researcher", palette_group: "Human resources", resource_kind: "human", default_rate_unit: "per_hour") }
  let!(:note) { create(:node_type, key: "text_box", label: "Text Box", palette_group: "Generic", resource_kind: "annotation", allows_custom_rate: false) }
  let(:project) { create(:workflow, owner: ana, name: "Clinic rollout") }

  def as(user) = sign_in(user)
  def error(body) = [body.dig("errors", 0, "extensions", "code"), body.dig("errors", 0, "message")]

  def create_team(name) = gql_data("mutation($n: String!) { createTeam(name: $n) { id name myRole } }", n: name)["createTeam"]
  def add_member(team, email, role) = gql("mutation($t: ID!, $e: String!, $r: TeamRole!) { addTeamMember(teamId: $t, email: $e, role: $r) { members { user { email } role } } }", t: team, e: email, r: role)
  def move(project_id, team) = gql("mutation($w: ID!, $t: ID) { setWorkflowTeam(workflowId: $w, teamId: $t) { team { name } myRole } }", w: project_id, t: team)

  def upsert(project_id, key, type: "researcher", **fields)
    types = { title: "String", taskStatus: "TaskStatus", taskPriority: "TaskPriority", assigneeId: "ID", notes: "String" }
    decl = fields.keys.map { |name| ", $#{name}: #{types.fetch(name)}" }.join
    args = fields.keys.map { |name| ", #{name}: $#{name}" }.join
    gql("mutation($w: ID!, $k: String!, $t: String!#{decl}) { upsertWorkflowNode(workflowId: $w, clientKey: $k, typeKey: $t#{args}) {
      id title taskStatus taskPriority notes assignee { email } tags { name } } }", w: project_id, k: key, t: type, **fields)
  end

  def tag(project_id, node_id, names) = gql("mutation($w: ID!, $n: ID!, $names: [String!]!) { setElementTags(workflowId: $w, nodeId: $n, names: $names) { tags { name color } } }", w: project_id, n: node_id, names: names)

  # Ana owns the team and the project; Ben edits; Cy views.
  def share_project
    as(ana)
    team = create_team("Clinic team")["id"]
    add_member(team, "BEN@example.test", "EDITOR")
    add_member(team, cy.email, "VIEWER")
    move(project.id, team)
    team
  end

  describe "teams" do
    it "are created with their creator as owner, and members are added by the email of an existing account" do
      as(ana)
      team = create_team("  Clinic   team ")
      expect(team).to include("name" => "Clinic team", "myRole" => "OWNER")
      expect(add_member(team["id"], "ben@example.test", "EDITOR").dig("data", "addTeamMember", "members")).to eq([
        { "user" => { "email" => "ana@example.test" }, "role" => "OWNER" }, { "user" => { "email" => "ben@example.test" }, "role" => "EDITOR" }
      ])
      expect(error(add_member(team["id"], "nobody@example.test", "EDITOR"))).to eq(["NOT_FOUND", "No one has an account with the email nobody@example.test"])
      expect(error(add_member(team["id"], "ben@example.test", "VIEWER"))).to eq(["VALIDATION_FAILED", "Person is already in this team"])
    end

    it "are managed by their owners only, and always keep an owner" do
      team = share_project
      as(ben)
      expect(error(add_member(team, outsider.email, "VIEWER"))).to eq(["FORBIDDEN", "Only the team's owners can change its members or name"])
      as(ana)
      leave = "mutation($t: ID!, $u: ID!) { removeTeamMember(teamId: $t, userId: $u) { id } }"
      expect(error(gql(leave, t: team, u: ana.id))).to eq(["VALIDATION_FAILED", "A team needs at least one owner"])
      gql_data("mutation($t: ID!, $u: ID!) { setTeamMemberRole(teamId: $t, userId: $u, role: OWNER) { id } }", t: team, u: ben.id)
      expect(gql_data(leave, t: team, u: ana.id)).to eq("removeTeamMember" => nil) # left; Ben owns it now
      as(cy)
      expect(gql_data("{ teams { name myRole members { user { email } } } }")["teams"]).to eq([
        { "name" => "Clinic team", "myRole" => "VIEWER", "members" => [{ "user" => { "email" => "ben@example.test" } }, { "user" => { "email" => "cy@example.test" } }] }
      ])
    end
  end

  describe "shared projects" do
    let!(:team) { share_project }

    it "open for every member, in their role, and stay hidden from everyone else" do
      roles = [ana, ben, cy].map { |user| as(user); gql_data("{ workflows { name team { name } myRole } }")["workflows"] }
      expect(roles).to eq([[{ "name" => "Clinic rollout", "team" => { "name" => "Clinic team" }, "myRole" => "OWNER" }],
                           [{ "name" => "Clinic rollout", "team" => { "name" => "Clinic team" }, "myRole" => "EDITOR" }],
                           [{ "name" => "Clinic rollout", "team" => { "name" => "Clinic team" }, "myRole" => "VIEWER" }]])
      as(outsider)
      expect(gql_data("{ workflows { id } }")["workflows"]).to eq([])
      expect(error(upsert(project.id, "x", title: "Sneaky"))).to eq(["NOT_FOUND", "Workflow not found"])
    end

    it "can be edited by editors but only read by viewers" do
      as(ben)
      expect(upsert(project.id, "a", title: "Intake").dig("data", "upsertWorkflowNode", "title")).to eq("Intake")
      as(cy)
      expect(error(upsert(project.id, "a", title: "Changed"))).to eq(["FORBIDDEN", "You can view this project but not change it"])
      expect(error(gql("mutation($w: ID!) { saveWorkflow(id: $w, name: \"Renamed\") { id } }", w: project.id))).to eq(["FORBIDDEN", "You can view this project but not change it"])
      expect(project.workflow_nodes.pluck(:title)).to eq(["Intake"])
    end

    it "are moved between teams by their owner only" do
      as(ben)
      expect(error(move(project.id, nil))).to eq(["FORBIDDEN", "Only the project's owner can move it to another team"])
      as(ana)
      expect(move(project.id, nil).dig("data", "setWorkflowTeam")).to eq("team" => nil, "myRole" => "OWNER")
      as(ben)
      expect(gql_data("{ workflows { id } }")["workflows"]).to eq([])
    end

    it "log every change, and give a teammate exactly what changed since they last looked" do
      as(ana)
      start = gql_data("query($w: ID!) { workflow(id: $w) { revision lockVersion } }", w: project.id)["workflow"]
      as(ben)
      a = upsert(project.id, "a", title: "Intake").dig("data", "upsertWorkflowNode", "id")
      b = upsert(project.id, "b", title: "Triage").dig("data", "upsertWorkflowNode", "id")
      gql_data("mutation($w: ID!, $n: ID!) { removeWorkflowNode(workflowId: $w, nodeId: $n) }", w: project.id, n: b)
      as(ana)
      changes = gql_data("query($w: ID!, $r: Int!) { workflow(id: $w) { lockVersion changesSince(revision: $r) {
        revision nodes { id title } removedNodeIds projectChanged reload activities { action subjectType subjectLabel actor { email } } } } }", w: project.id, r: start["revision"])["workflow"]
      expect(changes["lockVersion"]).to eq(start["lockVersion"]) # element edits never make the project form stale
      expect(changes["changesSince"]).to include("revision" => start["revision"] + 3, "nodes" => [{ "id" => a, "title" => "Intake" }],
                                                  "removedNodeIds" => [b], "projectChanged" => false, "reload" => false)
      expect(changes["changesSince"]["activities"].map { |x| x.values_at("action", "subjectType", "subjectLabel") }).to eq([%w[created element Intake], %w[created element Triage], %w[removed element Triage]])
      expect(changes["changesSince"]["activities"].map { |x| x["actor"]["email"] }.uniq).to eq(["ben@example.test"])
      gql_data("mutation($w: ID!) { setExchangeRate(workflowId: $w, currency: \"EUR\", rate: \"1.1\") { currency } }", w: project.id)
      latest = gql_data("query($w: ID!, $r: Int!) { workflow(id: $w) { changesSince(revision: $r) { projectChanged nodes { id } } } }", w: project.id, r: start["revision"] + 3)
      expect(latest["workflow"]["changesSince"]).to eq("projectChanged" => true, "nodes" => [])
    end

    it "ask for a full reload after an import" do
      as(ben)
      gql_data("mutation($w: ID!) { importWorkflow(workflowId: $w, nodes: [{ clientKey: \"i\", typeKey: \"researcher\" }], connections: []) { id } }", w: project.id)
      changes = gql_data("query($w: ID!) { workflow(id: $w) { changesSince(revision: 0) { reload activities { subjectType subjectLabel } } } }", w: project.id)["workflow"]["changesSince"]
      expect(changes).to eq("reload" => true, "activities" => [{ "subjectType" => "team", "subjectLabel" => "Clinic team" }, # moved into the team
                                                              { "subjectType" => "import", "subjectLabel" => "1 element" }])
    end
  end

  describe "task details" do
    let!(:team) { share_project }

    it "keep a status, priority, assignee, and notes on each element" do
      as(ben)
      task = upsert(project.id, "a", title: "Intake", taskStatus: "IN_PROGRESS", taskPriority: "URGENT", assigneeId: cy.id, notes: "Call the clinic first.").dig("data", "upsertWorkflowNode")
      expect(task).to include("taskStatus" => "IN_PROGRESS", "taskPriority" => "URGENT", "assignee" => { "email" => "cy@example.test" }, "notes" => "Call the clinic first.")
      unassigned = upsert(project.id, "a", assigneeId: nil, notes: "").dig("data", "upsertWorkflowNode")
      expect(unassigned).to include("assignee" => nil, "notes" => nil, "taskStatus" => "IN_PROGRESS")
      members = gql_data("query($w: ID!) { workflow(id: $w) { members { user { email } role } } }", w: project.id)["workflow"]["members"]
      expect(members.map { |m| [m["user"]["email"], m["role"]] }).to eq([["ana@example.test", "OWNER"], ["ben@example.test", "EDITOR"], ["cy@example.test", "VIEWER"]])
    end

    it "can only be assigned to someone who can open the project, and not to text boxes" do
      as(ben)
      expect(error(upsert(project.id, "a", assigneeId: outsider.id))).to eq(["VALIDATION_FAILED", "Assignee must be someone who can open the project"])
      expect(error(upsert(project.id, "t", type: "text_box", taskStatus: "DONE"))).to eq(["VALIDATION_FAILED", "Text boxes, logos, and visuals are not tasks: they have no status, priority, or assignee"])
    end

    it "lose an assignee who leaves the team" do
      as(ben)
      upsert(project.id, "a", assigneeId: cy.id)
      as(ana)
      gql_data("mutation($t: ID!, $u: ID!) { removeTeamMember(teamId: $t, userId: $u) { id } }", t: team, u: cy.id)
      expect(project.workflow_nodes.first.assignee_id).to be_nil
    end
  end

  describe "tags" do
    let!(:team) { share_project }
    let(:second) { as(ana); create(:workflow, owner: ana, name: "Second site").tap { |w| move(w.id, team) } }

    it "are shared by the team's projects, matched without regard to case" do
      as(ben)
      a = upsert(project.id, "a", title: "Intake").dig("data", "upsertWorkflowNode", "id")
      expect(tag(project.id, a, [" Urgent ", "phase 1", "urgent"]).dig("data", "setElementTags", "tags")).to eq([{ "name" => "Urgent", "color" => "slate" }, { "name" => "phase 1", "color" => "slate" }])
      elsewhere = second
      as(ben)
      b = upsert(elsewhere.id, "b", title: "Signage").dig("data", "upsertWorkflowNode", "id")
      tag(elsewhere.id, b, ["URGENT"])
      expect(Tag.where(team_id: team).pluck(:name).sort).to eq(["Urgent", "phase 1"]) # one "Urgent" for both projects
      expect(gql_data("query($w: ID!) { workflow(id: $w) { tags { name } } }", w: elsewhere.id)["workflow"]["tags"]).to eq([{ "name" => "phase 1" }, { "name" => "Urgent" }])
    end

    it "are renamed and recolored for every project at once" do
      as(ben)
      a = upsert(project.id, "a").dig("data", "upsertWorkflowNode", "id")
      tag(project.id, a, ["Urgent"])
      id = Tag.find_by!(team_id: team, name: "Urgent").id
      updated = gql_data("mutation($w: ID!, $t: ID!) { updateTag(workflowId: $w, tagId: $t, name: \"Critical\", color: \"red\") { name color } }", w: project.id, t: id)
      expect(updated["updateTag"]).to eq("name" => "Critical", "color" => "red")
      expect(error(gql("mutation($w: ID!, $t: ID!) { updateTag(workflowId: $w, tagId: $t, color: \"chartreuse\") { name } }", w: project.id, t: id))).to eq(["VALIDATION_FAILED", "Color is not included in the list"])
    end

    it "follow a project into another workspace by name" do
      as(ana)
      a = upsert(project.id, "a").dig("data", "upsertWorkflowNode", "id")
      tag(project.id, a, ["Urgent"])
      move(project.id, nil)
      expect(WorkflowNode.find(a).tags.map { |t| [t.name, t.team_id, t.owner_id] }).to eq([["Urgent", nil, ana.id]])
      expect(error(tag(project.id, upsert(project.id, "t", type: "text_box").dig("data", "upsertWorkflowNode", "id"), ["x"]))).to eq(["VALIDATION_FAILED", "Text boxes, logos, and visuals cannot be tagged"])
    end
  end

  describe "the task list across projects" do
    let!(:team) { share_project }
    let(:query) do
      "query($tags: [String!], $statuses: [TaskStatus!], $mine: Boolean, $search: String, $limit: Int, $offset: Int) {
        tasks(tagNames: $tags, statuses: $statuses, assignedToMe: $mine, search: $search, limit: $limit, offset: $offset) {
          totalCount tasks { title taskStatus workflow { name } } } }"
    end

    before do
      as(ben)
      ids = { "Intake" => %w[IN_PROGRESS URGENT], "Triage" => %w[BLOCKED NORMAL], "Wrap-up" => %w[DONE LOW], "Signage" => %w[NOT_STARTED HIGH] }.to_h do |title, (status, priority)|
        [title, upsert(project.id, title.downcase, title: title, taskStatus: status, taskPriority: priority, assigneeId: title == "Signage" ? ben.id : nil).dig("data", "upsertWorkflowNode", "id")]
      end
      upsert(project.id, "note", type: "text_box", title: "Read me")
      tag(project.id, ids["Intake"], ["urgent"]); tag(project.id, ids["Signage"], ["Urgent", "Facilities"])
      as(outsider)
      create(:workflow, owner: outsider, name: "Not shared").tap { |w| upsert(w.id, "z", title: "Hidden") }
      as(ben)
    end

    it "lists every task Ben can open, most pressing first, without text boxes" do
      page = gql_data(query)["tasks"]
      expect(page["totalCount"]).to eq(4)
      expect(page["tasks"].map { |t| [t["title"], t["taskStatus"], t["workflow"]["name"]] }).to eq([
        ["Triage", "BLOCKED", "Clinic rollout"], ["Intake", "IN_PROGRESS", "Clinic rollout"], ["Signage", "NOT_STARTED", "Clinic rollout"], ["Wrap-up", "DONE", "Clinic rollout"]
      ])
    end

    it "filters by tag, status, assignee, and text, a page at a time" do
      titles = ->(**vars) { gql_data(query, **vars)["tasks"]["tasks"].map { |t| t["title"] } }
      expect(titles.call(tags: ["URGENT"])).to eq(%w[Intake Signage])
      expect(titles.call(statuses: %w[DONE BLOCKED])).to eq(%w[Triage Wrap-up])
      expect(titles.call(mine: true)).to eq(["Signage"])
      expect(titles.call(search: "tri")).to eq(["Triage"])
      expect(titles.call(limit: 2, offset: 2)).to eq(%w[Signage Wrap-up])
      expect(gql_data(query, limit: 2)["tasks"]["totalCount"]).to eq(4)
    end
  end
end
