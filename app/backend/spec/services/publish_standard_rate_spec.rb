require "rails_helper"

RSpec.describe PublishStandardRate do
  it "creates the next immutable version for an administrator" do
    admin = create(:user, role: "admin")
    type = create(:node_type, key: "quanta_porto", is_quanta: true, allows_custom_rate: false)
    rate = described_class.call!(actor: admin, node_type_key: type.key, amount: "0.025", unit: "per_token", currency: "USD", effective_at: Time.current)
    expect(rate.version).to eq(1)
    expect(rate.amount).to eq(BigDecimal("0.025"))
  end

  it "rejects standard rate publication by regular members" do
    member = create(:user)
    expect { described_class.call!(actor: member, node_type_key: "quanta_porto", amount: 1, unit: "per_use", currency: "USD", effective_at: Time.current) }.to raise_error(SecurityError)
  end
end
