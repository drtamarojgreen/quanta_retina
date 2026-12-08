require "rails_helper"

RSpec.describe "Project designer GraphQL API", type: :request do
  let(:owner) { create(:user) }
  let(:admin) { create(:user, role: "admin") }
  let!(:quanta) { create(:node_type, key: "quanta_porto", label: "Quanta Porto", palette_group: "Quanta", is_quanta: true, allows_custom_rate: false, description: "Local LLM framework") }
  let!(:greenhouse) { create(:node_type, key: "reactome_layer", label: "Reactome Layer", palette_group: "Greenhouse") }
  let!(:human) { create(:node_type, key: "researcher", label: "Researcher", palette_group: "Human resources", resource_kind: "human", default_rate_unit: "per_hour") }
  let!(:annotation) { create(:node_type, key: "text_box", label: "Text Box", palette_group: "Generic", resource_kind: "annotation", allows_custom_rate: false) }

  def node_fields = "id clientKey title plannedStartOn plannedEndOn type { key resourceKind } rate { amount unit currency source version } estimate { status cost currency }"
  def upsert_query = <<~GQL
    mutation($workflowId: ID!, $clientKey: String!, $typeKey: String!, $title: String, $positionX: Decimal, $estimatedQuantity: Decimal,
             $estimatedQuantityUnit: String, $plannedStartOn: ISO8601Date, $plannedEndOn: ISO8601Date) {
      upsertWorkflowNode(workflowId: $workflowId, clientKey: $clientKey, typeKey: $typeKey, title: $title, positionX: $positionX,
        estimatedQuantity: $estimatedQuantity, estimatedQuantityUnit: $estimatedQuantityUnit,
        plannedStartOn: $plannedStartOn, plannedEndOn: $plannedEndOn) { #{node_fields} }
    }
  GQL
  def connect_query = "mutation($w: ID!, $from: ID!, $to: ID!, $type: String!) { createWorkflowConnection(workflowId: $w, fromNodeId: $from, toNodeId: $to, type: $type) { id type } }"

  def create_project(**attrs)
    gql_data(<<~GQL, name: "Research platform", plannedStartOn: "2027-01-01", plannedEndOn: "2027-03-31", **attrs)["saveWorkflow"]
      mutation($name: String!, $description: String, $plannedStartOn: ISO8601Date, $plannedEndOn: ISO8601Date) {
        saveWorkflow(name: $name, description: $description, plannedStartOn: $plannedStartOn, plannedEndOn: $plannedEndOn) {
          id name description currency plannedStartOn plannedEndOn lockVersion
        }
      }
    GQL
  end

  def add_node(project, client_key, type_key, **attrs) = gql_data(upsert_query, workflowId: project["id"], clientKey: client_key, typeKey: type_key, **attrs)["upsertWorkflowNode"]

  before { sign_in(owner) }

  it "exposes the palette with resource kinds, groups, descriptions, and cost policy" do
    types = gql_data("{ nodeTypes { key resourceKind paletteGroup description isQuanta allowsCustomRate defaultRateUnit } }")["nodeTypes"].index_by { |t| t["key"] }
    expect(types["quanta_porto"]).to include("resourceKind" => "AGENTIC", "paletteGroup" => "Quanta", "isQuanta" => true, "allowsCustomRate" => false, "description" => "Local LLM framework")
    expect(types["researcher"]).to include("resourceKind" => "HUMAN", "allowsCustomRate" => true, "defaultRateUnit" => "PER_HOUR")
    expect(types["text_box"]).to include("resourceKind" => "ANNOTATION", "allowsCustomRate" => false)
  end

  it "saves a project with a planning window and updates it with optimistic locking" do
    project = create_project(description: "Q1 build")
    expect(project).to include("name" => "Research platform", "description" => "Q1 build", "currency" => "USD", "plannedStartOn" => "2027-01-01", "plannedEndOn" => "2027-03-31")

    update = "mutation($id: ID!, $lock: Int, $end: ISO8601Date) { saveWorkflow(id: $id, name: \"Renamed\", plannedEndOn: $end, lockVersion: $lock) { name description plannedEndOn lockVersion } }"
    updated = gql_data(update, id: project["id"], lock: project["lockVersion"], end: "2027-06-30")["saveWorkflow"]
    expect(updated).to include("name" => "Renamed", "description" => "Q1 build", "plannedEndOn" => "2027-06-30")

    expect(error_code(gql(update, id: project["id"], lock: project["lockVersion"], end: "2027-07-31"))).to eq("STALE_VERSION")
    expect(error_code(gql(update, id: project["id"], lock: updated["lockVersion"], end: "2026-01-01"))).to eq("VALIDATION_FAILED")
  end

  it "plans a human resource with an editable hourly cost over a period" do
    project = create_project
    node = add_node(project, "researcher-1", "researcher", title: "Lead researcher", estimatedQuantity: (40 * 3600).to_s,
      estimatedQuantityUnit: "seconds", plannedStartOn: "2027-01-25", plannedEndOn: "2027-02-07")
    expect(node).to include("plannedStartOn" => "2027-01-25", "plannedEndOn" => "2027-02-07", "type" => { "key" => "researcher", "resourceKind" => "HUMAN" })

    priced = gql_data("mutation($w: ID!, $n: ID!) { setWorkflowNodeCustomRate(workflowId: $w, nodeId: $n, amount: \"95.50\", unit: PER_HOUR, currency: \"usd\") { #{node_fields} } }",
      w: project["id"], n: node["id"])["setWorkflowNodeCustomRate"]
    expect(priced["rate"]).to include("amount" => "95.5", "source" => "custom", "currency" => "USD")
    expect(priced["estimate"]).to include("status" => "PRICED", "cost" => "3820.0")

    schedule = gql_data("query($id: ID!) { workflow(id: $id) { costSchedule { granularity periods { startsOn endsOn totals { currency amount } } unscheduledNodeCount } } }", id: project["id"])["workflow"]["costSchedule"]
    expect(schedule["granularity"]).to eq("MONTH")
    expect(schedule["periods"].map { |p| [p["startsOn"], p["totals"].map { |t| t["amount"] }] })
      .to eq([["2027-01-01", ["1910.0"]], ["2027-02-01", ["1910.0"]], ["2027-03-01", []]]) # 7 of 14 days in each month
    expect(schedule["unscheduledNodeCount"]).to eq(0)
  end

  it "accepts explicit nulls for optional decimal fields, as the designer sends them" do
    project = create_project
    query = "mutation($w: ID!, $width: Decimal, $q: Decimal) { upsertWorkflowNode(workflowId: $w, clientKey: \"n\", typeKey: \"researcher\", width: $width, estimatedQuantity: $q) { width estimatedQuantity } }"
    expect(gql_data(query, w: project["id"], width: nil, q: nil)["upsertWorkflowNode"]).to eq("width" => nil, "estimatedQuantity" => nil)
    expect(gql(query, w: project["id"], width: "wide", q: nil)["errors"].first["message"]).to match(/invalid value/)
  end

  it "leaves fields alone when their variables are omitted, as the designer's edits rely on" do
    project = create_project
    node = add_node(project, "r", "researcher", title: "Lead", estimatedQuantity: "3600", estimatedQuantityUnit: "seconds", plannedStartOn: "2027-01-04", plannedEndOn: "2027-01-08")
    moved = gql_data(upsert_query, workflowId: project["id"], clientKey: "r", typeKey: "researcher", positionX: "240")["upsertWorkflowNode"]
    expect(moved).to include("id" => node["id"], "title" => "Lead", "plannedStartOn" => "2027-01-04", "plannedEndOn" => "2027-01-08")
    expect(WorkflowNode.find(node["id"])).to have_attributes(position_x: 240, estimated_quantity: 3600)
  end

  it "rejects unpaired or reversed element dates" do
    project = create_project
    body = gql(upsert_query, workflowId: project["id"], clientKey: "r", typeKey: "researcher", plannedStartOn: "2027-02-01", plannedEndOn: "2027-01-01")
    expect(error_code(body)).to eq("VALIDATION_FAILED")
    body = gql(upsert_query, workflowId: project["id"], clientKey: "r", typeKey: "researcher", plannedStartOn: "2027-02-01")
    expect(error_code(body)).to eq("VALIDATION_FAILED")
  end

  it "keeps standard costs read-only and annotations out of the estimate" do
    project = create_project
    porto = add_node(project, "porto", "quanta_porto")
    add_node(project, "label", "text_box", title: "Agentic layer")
    body = gql("mutation($w: ID!, $n: ID!) { setWorkflowNodeCustomRate(workflowId: $w, nodeId: $n, amount: \"1\", unit: PER_USE, currency: \"USD\") { id } }", w: project["id"], n: porto["id"])
    expect(error_code(body)).to eq("FORBIDDEN")

    workflow = gql_data("query($id: ID!) { workflow(id: $id) { nodes { clientKey estimate { status } } estimate { pricedNodeCount unpricedNodeCount } } }", id: project["id"])["workflow"]
    expect(workflow["nodes"].to_h { |n| [n["clientKey"], n["estimate"]["status"]] }).to eq("porto" => "MISSING_RATE", "label" => "NOT_BILLABLE")
    expect(workflow["estimate"]).to eq("pricedNodeCount" => 0, "unpricedNodeCount" => 1)
  end

  it "does not silently re-pin a Quanta element to a newer standard rate when it is edited" do
    v1 = PublishStandardRate.call!(actor: admin, node_type_key: "quanta_porto", amount: "0.01", unit: "per_token", currency: "USD", effective_at: 1.minute.ago)
    project = create_project
    porto = add_node(project, "porto", "quanta_porto")
    expect(porto["rate"]["version"]).to eq(v1.version)

    PublishStandardRate.call!(actor: admin, node_type_key: "quanta_porto", amount: "0.02", unit: "per_token", currency: "USD", effective_at: Time.current)
    moved = add_node(project, "porto", "quanta_porto", title: "Moved", positionX: "300")
    expect(moved["rate"]).to include("version" => 1, "amount" => "0.01")

    refreshed = gql_data("mutation($w: ID!, $n: ID!) { refreshStandardRate(workflowId: $w, nodeId: $n) { rate { version amount } } }", w: project["id"], n: porto["id"])["refreshStandardRate"]
    expect(refreshed["rate"]).to eq("version" => 2, "amount" => "0.02")
  end

  it "connects elements, retypes and removes connections, and rejects bad edges" do
    project = create_project
    a = add_node(project, "a", "researcher")
    b = add_node(project, "b", "quanta_porto")
    edge = gql_data(connect_query, w: project["id"], from: a["id"], to: b["id"], type: "orange_flow")["createWorkflowConnection"]
    expect(edge["type"]).to eq("orange_flow")

    expect(error_code(gql(connect_query, w: project["id"], from: a["id"], to: b["id"], type: "data_flow"))).to eq("VALIDATION_FAILED")
    expect(error_code(gql(connect_query, w: project["id"], from: a["id"], to: a["id"], type: "data_flow"))).to eq("VALIDATION_FAILED")
    expect(error_code(gql(connect_query, w: project["id"], from: b["id"], to: a["id"], type: "teleport"))).to eq("VALIDATION_FAILED")

    retyped = gql_data("mutation($w: ID!, $c: ID!) { updateWorkflowConnection(workflowId: $w, connectionId: $c, type: \"review\") { id type } }", w: project["id"], c: edge["id"])
    expect(retyped["updateWorkflowConnection"]["type"]).to eq("review")
    expect(gql_data("mutation($w: ID!, $c: ID!) { removeWorkflowConnection(workflowId: $w, connectionId: $c) }", w: project["id"], c: edge["id"])["removeWorkflowConnection"]).to be(true)
    expect(WorkflowConnection.count).to eq(0)
  end

  it "removes an element together with its connections" do
    project = create_project
    a = add_node(project, "a", "researcher")
    b = add_node(project, "b", "reactome_layer")
    gql_data(connect_query, w: project["id"], from: a["id"], to: b["id"], type: "data_flow")
    expect(gql_data("mutation($w: ID!, $n: ID!) { removeWorkflowNode(workflowId: $w, nodeId: $n) }", w: project["id"], n: a["id"])["removeWorkflowNode"]).to be(true)
    loaded = gql_data("query($id: ID!) { workflow(id: $id) { nodes { clientKey } connections { id } } }", id: project["id"])["workflow"]
    expect(loaded).to eq("nodes" => [{ "clientKey" => "b" }], "connections" => [])
  end

  it "keeps elements of a deactivated component type editable, but stops new ones" do
    project = create_project
    add_node(project, "r", "researcher")
    human.update!(active: false)
    expect(add_node(project, "r", "researcher", title: "Still editable")["title"]).to eq("Still editable")
    expect(error_code(gql(upsert_query, workflowId: project["id"], clientKey: "new", typeKey: "researcher"))).to eq("NOT_FOUND")
  end

  it "scopes every project mutation to its owner" do
    project = create_project
    node = add_node(project, "a", "researcher")
    sign_in(create(:user))
    expect(error_code(gql(upsert_query, workflowId: project["id"], clientKey: "x", typeKey: "researcher"))).to eq("NOT_FOUND")
    expect(error_code(gql("mutation($w: ID!, $n: ID!) { removeWorkflowNode(workflowId: $w, nodeId: $n) }", w: project["id"], n: node["id"]))).to eq("NOT_FOUND")
    expect(error_code(gql("mutation($id: ID!) { saveWorkflow(id: $id, name: \"Hijack\") { id } }", id: project["id"]))).to eq("NOT_FOUND")
  end
end
