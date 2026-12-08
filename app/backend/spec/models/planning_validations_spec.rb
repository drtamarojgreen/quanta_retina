require "rails_helper"

RSpec.describe "Planning validations" do
  it "requires an element's planned dates to be paired and ordered" do
    node = build(:workflow_node, planned_start_on: Date.new(2027, 1, 2))
    expect(node).not_to be_valid
    node.planned_end_on = Date.new(2027, 1, 1)
    expect(node).not_to be_valid
    expect(node.errors[:planned_end_on]).to eq(["must be on or after the planned start"])
    node.planned_end_on = Date.new(2027, 1, 2)
    expect(node).to be_valid
  end

  it "rejects implausible planning years such as typos" do
    expect(build(:workflow_node, planned_start_on: Date.new(2026, 1, 1), planned_end_on: Date.new(2206, 1, 1))).not_to be_valid
    expect(build(:workflow, planned_start_on: Date.new(1999, 12, 31))).not_to be_valid
    expect(build(:workflow, planned_start_on: Date.new(2099, 12, 31))).to be_valid
  end

  it "requires a project's planned end to be on or after its start" do
    workflow = build(:workflow, planned_start_on: Date.new(2027, 2, 1), planned_end_on: Date.new(2027, 1, 1))
    expect(workflow).not_to be_valid
    workflow.planned_end_on = nil
    expect(workflow).to be_valid
  end

  it "enforces planned date ordering in the database too" do
    node = create(:workflow_node)
    expect { node.update_columns(planned_start_on: Date.new(2027, 1, 2), planned_end_on: Date.new(2027, 1, 1)) }
      .to raise_error(ActiveRecord::StatementInvalid, /workflow_nodes_planned_dates_ordered/)
  end

  it "never lets annotation types carry a rate" do
    type = build(:node_type, resource_kind: "annotation", allows_custom_rate: true)
    expect(type).not_to be_valid
    type.allows_custom_rate = false
    expect(type).to be_valid
  end

  it "only accepts the designer's connection types and no self-loops" do
    node = create(:workflow_node)
    other = create(:workflow_node, workflow: node.workflow)
    expect(build(:workflow_connection, workflow: node.workflow, from_node: node, to_node: other, connection_type: "teleport")).not_to be_valid
    expect(build(:workflow_connection, workflow: node.workflow, from_node: node, to_node: node)).not_to be_valid
    expect(build(:workflow_connection, workflow: node.workflow, from_node: node, to_node: other)).to be_valid
  end
end
