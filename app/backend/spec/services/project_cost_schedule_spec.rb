require "rails_helper"

RSpec.describe ProjectCostSchedule do
  let(:workflow) { create(:workflow, planned_start_on: Date.new(2027, 1, 1), planned_end_on: Date.new(2027, 3, 31)) }
  let(:human) { create(:node_type, resource_kind: "human", palette_group: "Human resources", default_rate_unit: "per_hour") }

  def human_node(rate:, hours:, from: nil, to: nil, currency: "USD")
    create(:workflow_node, workflow: workflow, node_type: human,
      custom_rate_amount: BigDecimal(rate.to_s), custom_rate_unit: "per_hour", custom_rate_currency: currency,
      estimated_quantity: BigDecimal(hours.to_s) * 3600, estimated_quantity_unit: "seconds",
      planned_start_on: from, planned_end_on: to)
  end

  def totals_by_period(result) = result.periods.to_h { |period| [period.starts_on, period.totals.to_h { |t| [t[:currency], t[:amount]] }] }

  it "spreads an element's cost across months by days of overlap" do
    # 100 USD/h * 31 h = 3100 USD over Jan 22 - Feb 21: 10 days in January, 21 in February.
    human_node(rate: 100, hours: 31, from: Date.new(2027, 1, 22), to: Date.new(2027, 2, 21))
    totals = totals_by_period(described_class.call(workflow))
    expect(totals.keys).to eq([Date.new(2027, 1, 1), Date.new(2027, 2, 1), Date.new(2027, 3, 1)])
    expect(totals[Date.new(2027, 1, 1)]).to eq("USD" => BigDecimal("1000"))
    expect(totals[Date.new(2027, 2, 1)]).to eq("USD" => BigDecimal("2100"))
    expect(totals[Date.new(2027, 3, 1)]).to eq({})
  end

  it "keeps the period amounts summing exactly to the element cost despite rounding" do
    human_node(rate: 10, hours: 1, from: Date.new(2027, 1, 30), to: Date.new(2027, 2, 1)) # 10 USD over 3 days
    result = described_class.call(workflow)
    amounts = result.periods.flat_map(&:totals).map { |t| t[:amount] }
    expect(amounts.sum).to eq(BigDecimal("10"))
    expect(amounts).to all(satisfy { |amount| amount == amount.round(6) })
  end

  it "buckets by Monday-start weeks" do
    human_node(rate: 1, hours: 14, from: Date.new(2027, 1, 4), to: Date.new(2027, 1, 17)) # two full weeks
    workflow.update!(planned_start_on: Date.new(2027, 1, 4), planned_end_on: Date.new(2027, 1, 17))
    result = described_class.call(workflow, granularity: "week")
    expect(result.periods.map { |p| [p.starts_on, p.ends_on] }).to eq([[Date.new(2027, 1, 4), Date.new(2027, 1, 10)], [Date.new(2027, 1, 11), Date.new(2027, 1, 17)]])
    expect(result.periods.map { |p| p.totals.first[:amount] }).to eq([BigDecimal("7"), BigDecimal("7")])
  end

  it "splits each period into agentic, human, and material costs" do
    agentic = create(:node_type)
    human_node(rate: 10, hours: 1, from: Date.new(2027, 1, 5), to: Date.new(2027, 1, 5))
    create(:workflow_node, workflow: workflow, node_type: agentic, custom_rate_amount: 3, custom_rate_unit: "per_use",
      custom_rate_currency: "USD", planned_start_on: Date.new(2027, 1, 6), planned_end_on: Date.new(2027, 1, 6))
    pipeline = workflow.workflow_nodes.find_by!(node_type: agentic)
    pipeline.materials.create!(title: "GPU hours", unit_cost: 2, quantity: 3, currency: "USD")
    january = described_class.call(workflow).periods.first
    expect(january.category_totals).to eq([{ category: "agentic", currency: "USD", amount: BigDecimal("3") },
                                           { category: "human", currency: "USD", amount: BigDecimal("10") },
                                           { category: "material", currency: "USD", amount: BigDecimal("6") }])
    expect(january.totals).to eq([{ currency: "USD", amount: BigDecimal("19") }])
  end

  it "reports priced but undated elements as unscheduled, grouped by currency" do
    human_node(rate: 50, hours: 2)
    human_node(rate: 10, hours: 1, currency: "EUR")
    result = described_class.call(workflow)
    expect(result.unscheduled_node_count).to eq(2)
    expect(result.unscheduled_totals).to eq([{ currency: "EUR", amount: BigDecimal("10") }, { currency: "USD", amount: BigDecimal("100") }])
  end

  it "ignores unpriced and annotation elements" do
    create(:workflow_node, workflow: workflow, node_type: human, planned_start_on: Date.new(2027, 1, 1), planned_end_on: Date.new(2027, 1, 2))
    annotation = create(:node_type, resource_kind: "annotation", allows_custom_rate: false)
    create(:workflow_node, workflow: workflow, node_type: annotation, planned_start_on: Date.new(2027, 1, 1), planned_end_on: Date.new(2027, 1, 2))
    result = described_class.call(workflow)
    expect(result.periods.flat_map(&:totals)).to be_empty
    expect(result.unscheduled_node_count).to eq(0)
  end

  it "widens the range to elements planned outside the project window" do
    human_node(rate: 1, hours: 1, from: Date.new(2027, 5, 1), to: Date.new(2027, 5, 1))
    expect(described_class.call(workflow).periods.map(&:starts_on).last).to eq(Date.new(2027, 5, 1))
  end

  it "returns no periods for an undated project with no scheduled elements" do
    expect(described_class.call(create(:workflow)).periods).to eq([])
  end

  it "never allocates a negative share when rounding" do
    # A 0.000002 project fee over 22 days spanning four Monday-start weeks (7/7/7/1 days).
    create(:workflow_node, workflow: workflow, node_type: human, custom_rate_amount: BigDecimal("0.000002"), custom_rate_unit: "per_project",
      custom_rate_currency: "USD", planned_start_on: Date.new(2027, 1, 4), planned_end_on: Date.new(2027, 1, 25))
    amounts = described_class.call(workflow, granularity: "week").periods.flat_map(&:totals).map { |t| t[:amount] }
    expect(amounts).to all(be >= 0)
    expect(amounts.sum).to eq(BigDecimal("0.000002"))
  end

  it "always fits a monthly schedule, but rejects overly long weekly ones and unknown granularities" do
    human_node(rate: 1, hours: 1, from: Date.new(2027, 1, 1), to: Date.new(2099, 12, 31))
    expect(described_class.call(workflow).periods.size).to eq(876)
    expect { described_class.call(workflow, granularity: "week") }.to raise_error(ArgumentError, /more than 520 weeks/)
    expect { described_class.call(workflow, granularity: "day") }.to raise_error(ArgumentError, /granularity/)
  end
end
