require "rails_helper"

RSpec.describe "Project fees, dependencies, and atomic import", type: :request do
  let(:owner) { create(:user) }
  let!(:quanta) { create(:node_type, key: "quanta_porto", label: "Quanta Porto", palette_group: "Quanta", is_quanta: true, allows_custom_rate: false) }
  let!(:tool) { create(:node_type, key: "ml_pipeline", label: "ML Pipeline", palette_group: "Greenhouse") }
  let!(:human) { create(:node_type, key: "researcher", label: "Researcher", palette_group: "Human resources", resource_kind: "human", default_rate_unit: "per_hour") }
  let(:workflow) { create(:workflow, owner: owner, planned_start_on: Date.new(2027, 1, 1), planned_end_on: Date.new(2027, 3, 31)) }

  def set_rate_query = "mutation($w: ID!, $n: ID!, $amount: Decimal!, $unit: RateUnit!) { setWorkflowNodeCustomRate(workflowId: $w, nodeId: $n, amount: $amount, unit: $unit, currency: \"USD\") { rate { amount unit } estimate { status quantity quantityUnit cost } } }"
  def connect_query = "mutation($w: ID!, $a: ID!, $b: ID!, $dep: ConnectionDependency) { createWorkflowConnection(workflowId: $w, fromNodeId: $a, toNodeId: $b, type: \"data_flow\", dependency: $dep) { id dependency scheduleConflict } }"
  def import_query = <<~GQL
    mutation($workflowId: ID, $project: ImportProjectInput, $nodes: [ImportNodeInput!]!, $connections: [ImportConnectionInput!]!) {
      importWorkflow(workflowId: $workflowId, project: $project, nodes: $nodes, connections: $connections) {
        id name plannedStartOn nodes { clientKey title plannedStartOn rate { amount unit source } } connections { type dependency }
      }
    }
  GQL

  def node(type, **attrs) = create(:workflow_node, workflow: workflow, node_type: type, **attrs)

  before { sign_in(owner) }

  describe "human costs by the hour or by the project" do
    it "lists the units each component accepts" do
      units = gql_data("{ nodeTypes { key allowedRateUnits } }")["nodeTypes"].to_h { |t| [t["key"], t["allowedRateUnits"]] }
      expect(units).to eq("quanta_porto" => %w[PER_HOUR PER_TOKEN PER_USE], "ml_pipeline" => %w[PER_HOUR PER_TOKEN PER_USE], "researcher" => %w[PER_HOUR PER_PROJECT])
    end

    it "prices a per-project fee as the fee itself, whatever the planned effort" do
      person = node(human, estimated_quantity: 40 * 3600, estimated_quantity_unit: "seconds")
      result = gql_data(set_rate_query, w: workflow.id, n: person.id, amount: "4500", unit: "PER_PROJECT")["setWorkflowNodeCustomRate"]
      expect(result).to eq("rate" => { "amount" => "4500.0", "unit" => "PER_PROJECT" },
                           "estimate" => { "status" => "PRICED", "quantity" => "1.0", "quantityUnit" => "project", "cost" => "4500.0" })
    end

    it "spreads a project fee over the planned days like any other cost" do
      person = node(human, custom_rate_amount: 3100, custom_rate_unit: "per_project", custom_rate_currency: "USD",
        planned_start_on: Date.new(2027, 1, 22), planned_end_on: Date.new(2027, 2, 21))
      expect(NodeEstimateCalculator.call(person).cost).to eq(3100)
      periods = ProjectCostSchedule.call(workflow).periods
      expect(periods.first(2).map { |p| p.category_totals.sum { |t| t[:amount] } }).to eq([BigDecimal("1000"), BigDecimal("2100")])
    end

    it "rejects other units for people and project fees for agentic tools" do
      person = node(human); pipeline = node(tool)
      expect(gql(set_rate_query, w: workflow.id, n: person.id, amount: "1", unit: "PER_TOKEN").dig("errors", 0, "message")).to match(/per hour or per project/)
      expect(error_code(gql(set_rate_query, w: workflow.id, n: pipeline.id, amount: "1", unit: "PER_PROJECT"))).to eq("VALIDATION_FAILED")
      expect(gql_data(set_rate_query, w: workflow.id, n: pipeline.id, amount: "2", unit: "PER_USE")["setWorkflowNodeCustomRate"]["estimate"]["cost"]).to eq("2.0")
    end

    it "enforces the same rule in the database" do
      pipeline = node(tool)
      expect { pipeline.update_columns(custom_rate_amount: 1, custom_rate_unit: "per_project", custom_rate_currency: "USD") }
        .to raise_error(ActiveRecord::StatementInvalid, /only human resources can be charged per project/)
    end

    it "never lets an administrator publish a per-project standard rate" do
      admin = create(:user, role: "admin")
      sign_in(admin)
      body = gql("mutation { publishStandardRate(nodeTypeKey: \"quanta_porto\", amount: \"1\", unit: PER_PROJECT, currency: \"USD\", effectiveAt: \"2030-01-01T00:00:00Z\") { version } }")
      expect(error_code(body)).to eq("VALIDATION_FAILED")
      expect(StandardRate.count).to eq(0)
    end
  end

  describe "connection dependencies" do
    let(:design) { node(human, title: "Design", planned_start_on: Date.new(2027, 1, 4), planned_end_on: Date.new(2027, 1, 15)) }
    let(:build) { node(tool, title: "Build", planned_start_on: Date.new(2027, 1, 18), planned_end_on: Date.new(2027, 1, 29)) }

    it "defaults to concurrent and reports when concurrent elements never overlap" do
      edge = gql_data(connect_query, w: workflow.id, a: design.id, b: build.id, dep: nil)["createWorkflowConnection"]
      expect(edge).to include("dependency" => "CONCURRENT", "scheduleConflict" => "Design and Build are concurrent but their planned dates do not overlap")
    end

    it "accepts a successor that starts after its predecessor finishes" do
      edge = gql_data(connect_query, w: workflow.id, a: design.id, b: build.id, dep: "FINISH_TO_START")["createWorkflowConnection"]
      expect(edge).to include("dependency" => "FINISH_TO_START", "scheduleConflict" => nil)
    end

    it "flags a successor that starts before its predecessor finishes, as dates change" do
      edge = gql_data(connect_query, w: workflow.id, a: design.id, b: build.id, dep: "FINISH_TO_START")["createWorkflowConnection"]
      build.update!(planned_start_on: Date.new(2027, 1, 15))
      conflict = gql_data("query($id: ID!) { workflow(id: $id) { connections { id scheduleConflict } } }", id: workflow.id)["workflow"]["connections"]
      expect(conflict).to eq([{ "id" => edge["id"], "scheduleConflict" => "Build starts 2027-01-15 but must wait for Design to finish on 2027-01-15" }])
    end

    it "switches a connection between finish-before and concurrent" do
      edge = gql_data(connect_query, w: workflow.id, a: design.id, b: build.id, dep: "FINISH_TO_START")["createWorkflowConnection"]
      updated = gql_data("mutation($w: ID!, $c: ID!) { updateWorkflowConnection(workflowId: $w, connectionId: $c, dependency: CONCURRENT) { type dependency } }", w: workflow.id, c: edge["id"])
      expect(updated["updateWorkflowConnection"]).to eq("type" => "data_flow", "dependency" => "CONCURRENT")
    end

    it "rejects a circular finish-before chain, but allows the same loop as concurrent work" do
      review = node(human, title: "Review")
      gql_data(connect_query, w: workflow.id, a: design.id, b: build.id, dep: "FINISH_TO_START")
      gql_data(connect_query, w: workflow.id, a: build.id, b: review.id, dep: "FINISH_TO_START")
      body = gql(connect_query, w: workflow.id, a: review.id, b: design.id, dep: "FINISH_TO_START")
      expect(body.dig("errors", 0, "message")).to match(/circular finish-before chain/)
      expect(gql_data(connect_query, w: workflow.id, a: review.id, b: design.id, dep: "CONCURRENT")["createWorkflowConnection"]["dependency"]).to eq("CONCURRENT")
    end
  end

  describe "importWorkflow" do
    let(:good_nodes) do
      [{ clientKey: "lead", typeKey: "researcher", title: "Lead", positionX: "10", positionY: "20", plannedStartOn: "2027-01-04", plannedEndOn: "2027-01-15",
         customRate: { amount: "4500", unit: "PER_PROJECT", currency: "usd" } },
       { clientKey: "porto", typeKey: "quanta_porto", title: "Agent" }]
    end
    let(:good_connections) { [{ from: "lead", to: "porto", type: "orange_flow", dependency: "FINISH_TO_START" }] }

    it "creates a project with every element, editable cost, and connection" do
      project = gql_data(import_query, project: { name: "Imported plan", plannedStartOn: "2027-01-01" }, nodes: good_nodes, connections: good_connections)["importWorkflow"]
      expect(project).to include("name" => "Imported plan", "plannedStartOn" => "2027-01-01")
      expect(project["nodes"]).to contain_exactly(
        { "clientKey" => "lead", "title" => "Lead", "plannedStartOn" => "2027-01-04", "rate" => { "amount" => "4500.0", "unit" => "PER_PROJECT", "source" => "custom" } },
        { "clientKey" => "porto", "title" => "Agent", "plannedStartOn" => nil, "rate" => nil })
      expect(project["connections"]).to eq([{ "type" => "orange_flow", "dependency" => "FINISH_TO_START" }])
    end

    it "saves nothing and reports every problem when any part of the file is invalid" do
      bad_nodes = good_nodes + [
        { clientKey: "typo", typeKey: "researcher", plannedStartOn: "2027-02-30", plannedEndOn: "2027-03-01" },
        { clientKey: "ghost", typeKey: "time_machine" },
        { clientKey: "half", typeKey: "researcher", plannedStartOn: "2027-01-01" }
      ]
      bad_connections = good_connections + [{ from: "lead", to: "nobody" }, { from: "porto", to: "lead", type: "teleport" }]
      body = gql(import_query, project: { name: "Broken" }, nodes: bad_nodes, connections: bad_connections)
      expect(body["data"]).to be_nil
      expect(error_code(body)).to eq("VALIDATION_FAILED")
      expect(body.dig("errors", 0, "message")).to match(/nothing was saved/)
      expect(body.dig("errors", 0, "extensions", "details")).to contain_exactly(
        "Element 3 (typo): planned start “2027-02-30” is not a date (use YYYY-MM-DD)",
        "Element 4 (ghost): unknown component type “time_machine”",
        "Element 5 (half): Planned start and end dates must both be set",
        "Connection 2 (lead → nobody): no element with id “nobody”",
        "Connection 3 (porto → lead): Connection type is not included in the list")
      expect(Workflow.where(name: "Broken")).to be_empty
      expect(WorkflowNode.count).to eq(0)
      expect(WorkflowConnection.count).to eq(0)
    end

    it "leaves an existing project untouched when importing into it fails" do
      existing = node(human, client_key: "lead", title: "Keep me")
      body = gql(import_query, workflowId: workflow.id, nodes: good_nodes + [{ clientKey: "ghost", typeKey: "time_machine" }], connections: good_connections)
      expect(error_code(body)).to eq("VALIDATION_FAILED")
      expect(workflow.workflow_nodes.reload).to eq([existing])
      expect(existing.reload.title).to eq("Keep me")
    end

    it "adds elements with fresh ids when re-importing into the same project" do
      existing = node(human, client_key: "lead", title: "Keep me")
      project = gql_data(import_query, workflowId: workflow.id, nodes: good_nodes, connections: good_connections)["importWorkflow"]
      expect(project["nodes"].size).to eq(3)
      expect(existing.reload.title).to eq("Keep me")
      expect(project["nodes"].map { |n| n["clientKey"] }.count { |key| key.start_with?("node-") }).to eq(1)
    end

    it "rejects an editable cost on a standard-cost component and circular finish-before chains" do
      nodes = [{ clientKey: "a", typeKey: "quanta_porto", customRate: { amount: "1", unit: "PER_USE", currency: "USD" } },
               { clientKey: "b", typeKey: "ml_pipeline" }, { clientKey: "c", typeKey: "ml_pipeline" }]
      connections = [{ from: "b", to: "c", dependency: "finish_to_start" }, { from: "c", to: "b", dependency: "finish_to_start" }]
      details = gql(import_query, project: { name: "Loop" }, nodes: nodes, connections: connections).dig("errors", 0, "extensions", "details")
      expect(details).to include("Element 1 (a): Quanta Porto uses a standard cost and cannot take an editable cost",
                                 "Connection 2 (c → b): Dependency would create a circular finish-before chain")
      expect(Workflow.where(name: "Loop")).to be_empty
    end

    it "rejects empty files and duplicate element ids before touching the database" do
      expect(gql(import_query, nodes: [], connections: []).dig("errors", 0, "extensions", "details")).to eq(["The file has no elements to import"])
      dup = [{ clientKey: "x", typeKey: "ml_pipeline" }, { clientKey: "x", typeKey: "ml_pipeline" }]
      expect(gql(import_query, nodes: dup, connections: []).dig("errors", 0, "extensions", "details")).to eq(["The id “x” is used by more than one element"])
    end

    it "only imports into the signed-in user's own projects" do
      sign_in(create(:user))
      body = gql(import_query, workflowId: workflow.id, nodes: good_nodes, connections: [])
      expect(body.dig("errors", 0, "extensions", "details")).to eq(["The project to import into was not found"])
      expect(workflow.workflow_nodes.count).to eq(0)
    end
  end
end
