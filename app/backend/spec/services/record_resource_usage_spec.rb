require "rails_helper"

RSpec.describe RecordResourceUsage do
  it "records measured cost once with a pinned standard rate snapshot" do
    owner = create(:user)
    admin = create(:user, role: "admin")
    workflow = create(:workflow, owner: owner)
    type = create(:node_type, key: "quanta_porto", is_quanta: true, allows_custom_rate: false)
    rate = create(:standard_rate, node_type: type, published_by: admin, version: 1,
      amount: BigDecimal("0.025"), unit: "per_token", currency: "USD", effective_at: Time.current)
    node = create(:workflow_node, workflow: workflow, node_type: type, standard_rate: rate)
    args = { workflow_node: node, execution_id: SecureRandom.uuid, quantity: "800", occurred_at: Time.current, idempotency_key: "event-1" }
    usage = described_class.call!(**args)
    retry_record = described_class.call!(**args)
    expect(usage.id).to eq(retry_record.id)
    expect(usage.cost_amount).to eq(BigDecimal("20.000000"))
    expect(usage.standard_rate_id).to eq(rate.id)
  end
end
