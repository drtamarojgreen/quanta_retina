require "rails_helper"

# Regressions found in review: each example reproduces a reported bug.
RSpec.describe "Fee, import, and rate-guard regressions", type: :request do
  let(:owner) { create(:user) }
  let!(:human) { create(:node_type, key: "researcher", label: "Researcher", palette_group: "Human resources", resource_kind: "human", default_rate_unit: "per_hour") }
  let(:workflow) { create(:workflow, owner: owner) }

  def import_query = <<~GQL
    mutation($workflowId: ID, $project: ImportProjectInput, $nodes: [ImportNodeInput!]!, $connections: [ImportConnectionInput!]!) {
      importWorkflow(workflowId: $workflowId, project: $project, nodes: $nodes, connections: $connections) { id }
    }
  GQL

  def details(**variables) = gql(import_query, connections: [], **variables).dig("errors", 0, "extensions", "details")

  before { sign_in(owner) }

  describe "import reports every problem in one pass" do
    it "keeps other problems when a value would be rejected by the database" do
      problems = details(project: { name: "Bad sizes" }, nodes: [
        { clientKey: "a", typeKey: "time_machine" }, { clientKey: "b", typeKey: "researcher", width: "-5" },
        { clientKey: "c", typeKey: "researcher", positionX: "1e12" }, { clientKey: "d", typeKey: "researcher", height: "Infinity" }])
      expect(problems).to contain_exactly(
        "Element 1 (a): unknown component type “time_machine”",
        "Element 2 (b): Width must be greater than 0",
        "Element 3 (c): Position x must be less than 1000000000.0",
        "Element 4 (d): height “Infinity” is not a finite number")
      expect(Workflow.where(name: "Bad sizes")).to be_empty
    end

    it "still checks the elements when the project fields are invalid" do
      problems = details(project: { name: "Bad project", currency: "DOLLARS" }, nodes: [{ clientKey: "a", typeKey: "time_machine" }])
      expect(problems).to contain_exactly(a_string_starting_with("Project: Currency"), "Element 1 (a): unknown component type “time_machine”")
      expect(Workflow.where(name: "Bad project")).to be_empty
    end

    it "reports a duplicate id alongside other problems" do
      problems = details(project: { name: "Dupes" }, nodes: [
        { clientKey: "x", typeKey: "researcher" }, { clientKey: "x", typeKey: "researcher" }, { clientKey: "y", typeKey: "time_machine" }])
      expect(problems).to contain_exactly("The id “x” is used by more than one element", "Element 3 (y): unknown component type “time_machine”")
    end
  end

  describe "recording usage against a per-project fee" do
    let(:person) { create(:workflow_node, workflow: workflow, node_type: human, custom_rate_amount: 4500, custom_rate_unit: "per_project", custom_rate_currency: "USD") }

    def record(share, key) = RecordResourceUsage.call!(workflow_node: person, execution_id: SecureRandom.uuid, quantity: share, occurred_at: Time.current, idempotency_key: key)

    it "bills shares of the fee and never more than the whole fee" do
      expect(record("0.5", "milestone-1").cost_amount).to eq(2250)
      expect(record("0.5", "milestone-2").cost_amount).to eq(2250)
      expect { record("0.1", "milestone-3") }.to raise_error(ArgumentError, /more than the whole project fee/)
      expect(record("0.5", "milestone-1").cost_amount).to eq(2250) # an idempotent retry is not a new charge
    end

    it "rejects quantities that are not a share of the fee, such as hours" do
      expect { record("3600", "hours") }.to raise_error(ArgumentError, /between 0 and 1/)
      expect(ResourceUsage.count).to eq(0)
    end
  end

  it "lets an older element with a unit no longer offered keep being repriced" do
    legacy = create(:workflow_node, workflow: workflow, node_type: human)
    ActiveRecord::Base.connection.execute("ALTER TABLE workflow_nodes DISABLE TRIGGER workflow_nodes_rate_guard")
    legacy.update_columns(custom_rate_amount: 1, custom_rate_unit: "per_token", custom_rate_currency: "USD")
    ActiveRecord::Base.connection.execute("ALTER TABLE workflow_nodes ENABLE TRIGGER workflow_nodes_rate_guard")

    body = gql_data("mutation($w: ID!, $n: ID!) { setWorkflowNodeCustomRate(workflowId: $w, nodeId: $n, amount: \"99\", unit: PER_TOKEN, currency: \"USD\") { rate { amount unit } } }",
      w: workflow.id, n: legacy.id)
    expect(body["setWorkflowNodeCustomRate"]["rate"]).to eq("amount" => "99.0", "unit" => "PER_TOKEN")
    expect { legacy.reload.update_columns(custom_rate_unit: "per_use") }.to raise_error(ActiveRecord::StatementInvalid, /per hour or per project/)
  end
end
