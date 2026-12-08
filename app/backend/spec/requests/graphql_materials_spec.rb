require "rails_helper"

RSpec.describe "Material resources", type: :request do
  let(:owner) { create(:user) }
  let!(:human) { create(:node_type, key: "researcher", label: "Researcher", palette_group: "Human resources", resource_kind: "human", default_rate_unit: "per_hour") }
  let!(:tool) { create(:node_type, key: "ml_pipeline", label: "ML Pipeline", palette_group: "Greenhouse") }
  let!(:label) { create(:node_type, key: "text_box", label: "Text Box", palette_group: "Generic", resource_kind: "annotation", allows_custom_rate: false) }
  let(:workflow) { create(:workflow, owner: owner, currency: "USD", planned_start_on: Date.new(2027, 1, 1), planned_end_on: Date.new(2027, 2, 28)) }
  let(:pipeline) do
    create(:workflow_node, workflow: workflow, node_type: tool, custom_rate_amount: 10, custom_rate_unit: "per_use", custom_rate_currency: "USD",
      planned_start_on: Date.new(2027, 1, 22), planned_end_on: Date.new(2027, 2, 21))
  end

  def add_query = "mutation($w: ID!, $n: ID!, $title: String!, $description: String, $unitCost: Decimal!, $currency: String, $quantity: Decimal) {
    addWorkflowNodeMaterial(workflowId: $w, nodeId: $n, title: $title, description: $description, unitCost: $unitCost, currency: $currency, quantity: $quantity) {
      id title description unitCost currency quantity cost position } }"

  def add(node = pipeline, **attrs) = gql(add_query, w: workflow.id, n: node.id, title: "EEG headset", unitCost: "350", **attrs)

  before { sign_in(owner) }

  it "stores a material as a structured record and prices it as unit cost × quantity" do
    material = add(description: "Research-grade, 32 channels", quantity: "4").dig("data", "addWorkflowNodeMaterial")
    expect(material).to include("title" => "EEG headset", "description" => "Research-grade, 32 channels", "unitCost" => "350.0",
                                "currency" => "USD", "quantity" => "4.0", "cost" => "1400.0", "position" => 0)
    record = WorkflowNodeMaterial.find(material["id"])
    expect(record).to have_attributes(workflow_node_id: pipeline.id, unit_cost: 350, quantity: 4, currency: "USD")
  end

  it "defaults the quantity to one and the currency to the project's, and keeps materials in order" do
    first = add.dig("data", "addWorkflowNodeMaterial")
    second = add(title: "Licence", unitCost: "99.5", currency: "eur").dig("data", "addWorkflowNodeMaterial")
    expect(first).to include("quantity" => "1.0", "currency" => "USD", "position" => 0)
    expect(second).to include("currency" => "EUR", "position" => 1)
    titles = gql_data("query($id: ID!) { workflow(id: $id) { nodes { materials { title } } } }", id: workflow.id)["workflow"]["nodes"].first["materials"]
    expect(titles).to eq([{ "title" => "EEG headset" }, { "title" => "Licence" }])
  end

  it "adds materials to the element, project, and schedule estimates" do
    add(quantity: "4")
    add(title: "Licence", unitCost: "99.5", currency: "EUR")
    data = gql_data(<<~GQL, id: workflow.id)["workflow"]
      query($id: ID!) { workflow(id: $id) {
        nodes { estimate { cost } materialTotals { currency amount } }
        estimate { totals { currency amount } materialTotals { currency amount } }
        costSchedule { periods { startsOn categoryTotals { category currency amount } } }
      } }
    GQL
    expect(data["nodes"].first).to eq("estimate" => { "cost" => "10.0" },
      "materialTotals" => [{ "currency" => "EUR", "amount" => "99.5" }, { "currency" => "USD", "amount" => "1400.0" }])
    expect(data["estimate"]["totals"]).to eq([{ "currency" => "EUR", "amount" => "99.5" }, { "currency" => "USD", "amount" => "1410.0" }])
    expect(data["estimate"]["materialTotals"]).to eq([{ "currency" => "EUR", "amount" => "99.5" }, { "currency" => "USD", "amount" => "1400.0" }])
    january = data["costSchedule"]["periods"].first["categoryTotals"]
    # 10 of the 31 planned days fall in January.
    expect(january).to include({ "category" => "MATERIAL", "currency" => "USD", "amount" => "451.612903" }, { "category" => "AGENTIC", "currency" => "USD", "amount" => "3.225806" })
  end

  it "prices materials even when the element's own rate is not set" do
    person = create(:workflow_node, workflow: workflow, node_type: human)
    add(person, title: "Travel", unitCost: "800")
    estimate = gql_data("query($id: ID!) { workflow(id: $id) { estimate { pricedNodeCount unpricedNodeCount totals { amount } } } }", id: workflow.id)["workflow"]["estimate"]
    expect(estimate).to eq("pricedNodeCount" => 0, "unpricedNodeCount" => 1, "totals" => [{ "amount" => "800.0" }])
  end

  it "updates only the given fields and removes materials" do
    id = add(description: "old").dig("data", "addWorkflowNodeMaterial", "id")
    update = "mutation($w: ID!, $m: ID!, $q: Decimal, $d: String) { updateWorkflowNodeMaterial(workflowId: $w, materialId: $m, quantity: $q, description: $d) { title description quantity cost } }"
    expect(gql_data(update, w: workflow.id, m: id, q: "2")["updateWorkflowNodeMaterial"]).to eq("title" => "EEG headset", "description" => "old", "quantity" => "2.0", "cost" => "700.0")
    expect(gql_data(update, w: workflow.id, m: id, d: nil)["updateWorkflowNodeMaterial"]["description"]).to be_nil
    expect(gql_data("mutation($w: ID!, $m: ID!) { removeWorkflowNodeMaterial(workflowId: $w, materialId: $m) }", w: workflow.id, m: id)["removeWorkflowNodeMaterial"]).to be(true)
    expect(WorkflowNodeMaterial.count).to eq(0)
  end

  it "validates titles, amounts, and currencies" do
    expect(add(title: "  ").dig("errors", 0, "message")).to match(/Title can't be blank/)
    expect(add(unitCost: "-1").dig("errors", 0, "message")).to match(/Unit cost must be greater than or equal to 0/)
    expect(add(quantity: "-2").dig("errors", 0, "message")).to match(/Quantity must be greater than or equal to 0/)
    expect(add(currency: "DOLLARS").dig("errors", 0, "extensions", "code")).to eq("VALIDATION_FAILED")
  end

  it "keeps annotations free of materials, in the model and the database" do
    note = create(:workflow_node, workflow: workflow, node_type: label)
    expect(add(note).dig("errors", 0, "message")).to match(/Annotations cannot carry materials/)
    expect { ActiveRecord::Base.connection.execute("INSERT INTO workflow_node_materials (id, workflow_node_id, title, unit_cost, created_at, updated_at) VALUES (gen_random_uuid(), '#{note.id}', 'x', 1, now(), now())") }
      .to raise_error(ActiveRecord::StatementInvalid, /annotations cannot carry materials/)
  end

  it "deletes an element's materials with it" do
    add
    gql_data("mutation($w: ID!, $n: ID!) { removeWorkflowNode(workflowId: $w, nodeId: $n) }", w: workflow.id, n: pipeline.id)
    expect(WorkflowNodeMaterial.count).to eq(0)
  end

  it "scopes material changes to the project's owner" do
    id = add.dig("data", "addWorkflowNodeMaterial", "id")
    sign_in(create(:user))
    expect(error_code(add)).to eq("NOT_FOUND")
    expect(error_code(gql("mutation($w: ID!, $m: ID!) { removeWorkflowNodeMaterial(workflowId: $w, materialId: $m) }", w: workflow.id, m: id))).to eq("NOT_FOUND")
    expect(WorkflowNodeMaterial.count).to eq(1)
  end

  describe "importing materials" do
    def import_query = "mutation($p: ImportProjectInput, $n: [ImportNodeInput!]!) { importWorkflow(project: $p, nodes: $n, connections: []) { nodes { materials { title quantity cost currency } } } }"

    it "imports each element's materials with the file" do
      nodes = [{ clientKey: "a", typeKey: "ml_pipeline", materials: [{ title: "GPU hours", unitCost: "2.5", quantity: "40" }, { title: "Licence", unitCost: "99", currency: "eur" }] }]
      materials = gql_data(import_query, p: { name: "With materials" }, n: nodes)["importWorkflow"]["nodes"].first["materials"]
      expect(materials).to eq([{ "title" => "GPU hours", "quantity" => "40.0", "cost" => "100.0", "currency" => "USD" },
                               { "title" => "Licence", "quantity" => "1.0", "cost" => "99.0", "currency" => "EUR" }])
    end

    it "rejects the whole file when a material is invalid" do
      nodes = [{ clientKey: "a", typeKey: "ml_pipeline", materials: [{ title: "", unitCost: "lots" }, { title: "Ok", unitCost: "-3" }] }]
      details = gql(import_query, p: { name: "Bad materials" }, n: nodes).dig("errors", 0, "extensions", "details")
      expect(details).to contain_exactly("Element 1 (a), material 1: unit cost “lots” is not a number",
                                         "Element 1 (a), material 2 (Ok): Unit cost must be greater than or equal to 0")
      expect(Workflow.where(name: "Bad materials")).to be_empty
      expect(WorkflowNodeMaterial.count).to eq(0)
    end
  end
end

RSpec.describe "Material resources and element types", type: :request do
  it "refuses to turn an element with materials into an annotation" do
    owner = create(:user)
    tool = create(:node_type, key: "ml_pipeline", label: "ML Pipeline")
    create(:node_type, key: "text_box", label: "Text Box", resource_kind: "annotation", allows_custom_rate: false)
    workflow = create(:workflow, owner: owner)
    node = create(:workflow_node, workflow: workflow, node_type: tool, client_key: "n")
    node.materials.create!(title: "Headset", unit_cost: 350, currency: "USD")
    sign_in(owner)
    body = gql("mutation($w: ID!) { upsertWorkflowNode(workflowId: $w, clientKey: \"n\", typeKey: \"text_box\") { id } }", w: workflow.id)
    expect(body.dig("errors", 0, "message")).to match(/cannot be an annotation while the element has materials/)
    expect(node.reload.node_type).to eq(tool)
  end
end
