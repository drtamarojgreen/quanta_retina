require "rails_helper"

RSpec.describe NodeEstimateCalculator do
  let(:workflow) { create(:workflow) }
  let(:node_type) { create(:node_type) }

  it "calculates hourly estimates using seconds and decimal math" do
    node = create(:workflow_node, workflow: workflow, node_type: node_type,
      custom_rate_amount: BigDecimal("12"), custom_rate_unit: "per_hour", custom_rate_currency: "USD",
      estimated_quantity: BigDecimal("1800"), estimated_quantity_unit: "seconds")
    result = described_class.call(node)
    expect(result.cost).to eq(BigDecimal("6.000000"))
    expect(result.currency).to eq("USD")
    expect(result.status).to eq("PRICED")
  end

  it "marks nodes without rates as missing instead of free" do
    node = create(:workflow_node, workflow: workflow, node_type: node_type)
    expect(described_class.call(node).status).to eq("MISSING_RATE")
  end

  it "defaults per-use estimates to one use" do
    node = create(:workflow_node, workflow: workflow, node_type: node_type,
      custom_rate_amount: BigDecimal("0.25"), custom_rate_unit: "per_use", custom_rate_currency: "USD")
    result = described_class.call(node)
    expect(result.quantity).to eq(BigDecimal("1"))
    expect(result.cost).to eq(BigDecimal("0.25"))
  end

  it "does not price an incompatible quantity unit" do
    node = create(:workflow_node, workflow: workflow, node_type: node_type,
      custom_rate_amount: BigDecimal("1"), custom_rate_unit: "per_token", custom_rate_currency: "USD",
      estimated_quantity: BigDecimal("20"), estimated_quantity_unit: "seconds")
    expect(described_class.call(node).status).to eq("MISSING_QUANTITY")
  end
end
