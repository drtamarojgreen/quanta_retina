require "rails_helper"

# Project totals are summed from each element's stored estimate, and conflicts are read from
# each connection's stored flag. These must always equal pricing every element and checking
# every connection from scratch, whatever edits got the project there.
RSpec.describe "Stored estimates and conflict flags", type: :request do
  let(:owner) { create(:user) }
  let!(:human) { create(:node_type, key: "researcher", label: "Researcher", palette_group: "Human resources", resource_kind: "human", default_rate_unit: "per_hour") }
  let!(:tool) { create(:node_type, key: "ml_pipeline", label: "ML Pipeline", palette_group: "Greenhouse") }
  let!(:quanta) { create(:node_type, key: "quanta_porto", label: "Quanta Porto", palette_group: "Quanta", is_quanta: true, allows_custom_rate: false) }
  let!(:note) { create(:node_type, key: "text_box", label: "Text Box", palette_group: "Generic", resource_kind: "annotation", allows_custom_rate: false) }
  let(:workflow) { create(:workflow, owner: owner, currency: "USD") }

  before { sign_in(owner) }

  def mutate(query, **variables) = gql_data(query, w: workflow.id, **variables)

  def upsert(key, type, **fields)
    vars = fields.map { |name, _| "$#{name}: #{%i[estimatedQuantity].include?(name) ? 'Decimal' : %i[plannedStartOn plannedEndOn].include?(name) ? 'ISO8601Date' : 'String'}" }.join(", ")
    args = fields.keys.map { |name| "#{name}: $#{name}" }.join(", ")
    query = "mutation($w: ID!, $k: String!, $t: String!#{vars.empty? ? '' : ", #{vars}"}) { upsertWorkflowNode(workflowId: $w, clientKey: $k, typeKey: $t#{args.empty? ? '' : ", #{args}"}) { id } }"
    mutate(query, k: key, t: type, **fields)["upsertWorkflowNode"]["id"]
  end

  def set_rate(id, amount, unit, currency = "USD")
    mutate("mutation($w: ID!, $n: ID!, $a: Decimal!, $u: RateUnit!, $c: String!) { setWorkflowNodeCustomRate(workflowId: $w, nodeId: $n, amount: $a, unit: $u, currency: $c) { id } }",
           n: id, a: amount, u: unit, c: currency)
  end

  def connect(from, to, dependency)
    mutate("mutation($w: ID!, $f: ID!, $t: ID!, $d: ConnectionDependency) { createWorkflowConnection(workflowId: $w, fromNodeId: $f, toNodeId: $t, type: \"data_flow\", dependency: $d) { id } }",
           f: from, t: to, d: dependency)["createWorkflowConnection"]["id"]
  end

  def expect_stored_to_match_recomputed
    fresh = Workflow.find(workflow.id)
    nodes = fresh.workflow_nodes.includes(:node_type, :standard_rate, :materials).to_a
    expect(fresh.estimate.slice(:priced_node_count, :unpriced_node_count, :totals, :material_totals)).to eq(NodeEstimateCalculator.workflow(nodes))
    nodes.each do |node|
      estimate = NodeEstimateCalculator.call(node)
      expect([node.estimate_status, node.estimated_cost, node.estimated_cost_currency]).to eq([estimate.status, estimate.cost, estimate.currency]), "stored estimate of #{node.title}"
    end
    fresh.workflow_connections.includes(from_node: :node_type, to_node: :node_type).each do |connection|
      expect(connection.in_conflict).to eq(connection.schedule_conflict.present?), "stored conflict of #{connection.from_node.title} → #{connection.to_node.title}"
    end
  end

  it "stay equal to a from-scratch recalculation through every kind of edit" do
    create(:standard_rate, node_type: quanta, amount: 2, unit: "per_use", currency: "USD", version: 1, effective_at: 1.day.ago)
    a = upsert("a", "researcher", title: "Analyst", estimatedQuantity: "36000", estimatedQuantityUnit: "seconds", plannedStartOn: "2027-01-04", plannedEndOn: "2027-01-29")
    b = upsert("b", "ml_pipeline", title: "Pipeline", plannedStartOn: "2027-01-18", plannedEndOn: "2027-02-12")
    c = upsert("c", "quanta_porto", title: "Porto", plannedStartOn: "2027-03-01", plannedEndOn: "2027-03-05")
    upsert("t", "text_box", title: "Note")
    expect_stored_to_match_recomputed

    set_rate(a, "80", "PER_HOUR")
    set_rate(b, "12000", "PER_USE", "JPY")
    first = connect(a, b, "FINISH_TO_START") # b starts before a finishes: a conflict
    connect(b, c, "CONCURRENT")              # never overlap: a conflict
    expect(Workflow.find(workflow.id).conflicting_connections.count).to eq(2)
    expect_stored_to_match_recomputed

    upsert("b", "ml_pipeline", plannedStartOn: "2027-02-01", plannedEndOn: "2027-03-02") # fixes both
    expect(Workflow.find(workflow.id).conflicting_connections.count).to eq(0)
    expect_stored_to_match_recomputed

    mutate("mutation($w: ID!, $id: ID!) { updateWorkflowConnection(workflowId: $w, connectionId: $id, dependency: CONCURRENT) { id } }", id: first)
    upsert("a", "researcher", estimatedQuantity: "72000")
    mutate("mutation($w: ID!, $n: ID!) { addWorkflowNodeMaterial(workflowId: $w, nodeId: $n, title: \"Licence\", unitCost: \"19.995\", quantity: \"3\", currency: \"EUR\") { id } }", n: a)
    set_rate(a, "4500", "PER_PROJECT")
    expect_stored_to_match_recomputed

    upsert("b", "researcher") # retyping clears a rate the new type does not accept
    upsert("a", "researcher", plannedStartOn: "2027-03-10", plannedEndOn: "2027-03-12")
    expect_stored_to_match_recomputed
  end

  it "come back with an edit: the project's estimate, and the edited element's own connections" do
    a = upsert("a", "researcher", title: "Analyst", plannedStartOn: "2027-01-04", plannedEndOn: "2027-01-29")
    b = upsert("b", "ml_pipeline", title: "Pipeline", plannedStartOn: "2027-01-18", plannedEndOn: "2027-02-12")
    c = upsert("c", "ml_pipeline", title: "Other", plannedStartOn: "2027-05-01", plannedEndOn: "2027-05-02")
    late = connect(a, b, "FINISH_TO_START")
    elsewhere = connect(c, a, "CONCURRENT") # never overlap
    set_rate(b, "10", "PER_USE")
    query = "mutation($w: ID!, $n: ID!, $s: ISO8601Date, $e: ISO8601Date) { upsertWorkflowNode(workflowId: $w, nodeId: $n, clientKey: \"b\", typeKey: \"ml_pipeline\", plannedStartOn: $s, plannedEndOn: $e) {
      connectionTimings { connectionId scheduleConflict } workflow { estimate { totals { currency amount } } } } }"
    reply = mutate(query, n: b, s: "2027-02-01", e: "2027-02-20")["upsertWorkflowNode"]
    expect(reply["connectionTimings"]).to eq([{ "connectionId" => late, "scheduleConflict" => nil }]) # b's only connection, now on time
    expect(reply["workflow"]["estimate"]["totals"]).to eq([{ "currency" => "USD", "amount" => "10.0" }])
    expect(Workflow.find(workflow.id).conflicting_connections.pluck(:id)).to eq([elsewhere]) # untouched, still in conflict
  end

  it "follow a catalog change to a component's kind" do
    a = upsert("a", "ml_pipeline", title: "Pipeline")
    set_rate(a, "25", "PER_USE")
    expect(Workflow.find(workflow.id).estimate[:totals]).to eq([{ currency: "USD", amount: BigDecimal("25") }])
    catalog = Tempfile.new(["catalog", ".yml"])
    catalog.write({ "ml_pipeline" => { "label" => "ML Pipeline", "palette_group" => "Greenhouse", "resource_kind" => "human" } }.to_yaml); catalog.close
    CatalogLoader.load!(catalog.path)
    expect(WorkflowNode.find(a).estimate_status).to eq("PRICED")
    expect_stored_to_match_recomputed
    catalog = Tempfile.new(["catalog", ".yml"])
    catalog.write({ "ml_pipeline" => { "label" => "ML Pipeline", "palette_group" => "Generic", "resource_kind" => "annotation" } }.to_yaml); catalog.close
    CatalogLoader.load!(catalog.path)
    expect(WorkflowNode.find(a).estimate_status).to eq("NOT_BILLABLE")
    expect(Workflow.find(workflow.id).estimate[:totals]).to eq([])
    expect_stored_to_match_recomputed
  end

  it "are stored by the bulk import too" do
    nodes = [{ clientKey: "x", typeKey: "researcher", title: "X", customRate: { amount: "50", unit: "per_hour", currency: "USD" }, estimatedQuantity: "7200", estimatedQuantityUnit: "seconds",
               plannedStartOn: "2027-01-10", plannedEndOn: "2027-01-20", materials: [{ title: "Kit", unitCost: "10.5", quantity: "2" }] },
             { clientKey: "y", typeKey: "ml_pipeline", title: "Y", customRate: { amount: "3", unit: "per_use", currency: "USD" }, plannedStartOn: "2027-01-15", plannedEndOn: "2027-01-30" },
             { clientKey: "z", typeKey: "text_box", title: "Z" }]
    connections = [{ from: "x", to: "y", dependency: "finish_to_start" }]
    query = "mutation($nodes: [ImportNodeInput!]!, $connections: [ImportConnectionInput!]!) { importWorkflow(workflowId: \"#{workflow.id}\", nodes: $nodes, connections: $connections) { id } }"
    gql_data(query, nodes: nodes, connections: connections)
    expect(Workflow.find(workflow.id).estimate[:totals]).to eq([{ currency: "USD", amount: BigDecimal("124") }]) # 2 h × 50 + 21 + 3
    expect(Workflow.find(workflow.id).conflicting_connections.count).to eq(1)
    expect_stored_to_match_recomputed
  end
end
