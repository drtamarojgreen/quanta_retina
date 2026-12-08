require "rails_helper"

RSpec.describe "International currencies and mixed-currency projects", type: :request do
  let(:owner) { create(:user) }
  let!(:human) { create(:node_type, key: "researcher", label: "Researcher", palette_group: "Human resources", resource_kind: "human", default_rate_unit: "per_hour") }
  let!(:tool) { create(:node_type, key: "ml_pipeline", label: "ML Pipeline", palette_group: "Greenhouse") }
  let(:workflow) { create(:workflow, owner: owner, currency: "USD", planned_start_on: Date.new(2027, 1, 1), planned_end_on: Date.new(2027, 2, 28)) }

  # 10 hours at 50 USD in January, plus a 200 EUR material; a 15,000 JPY tool run in February.
  let!(:analyst) do
    create(:workflow_node, workflow: workflow, node_type: human, custom_rate_amount: 50, custom_rate_unit: "per_hour", custom_rate_currency: "USD",
      estimated_quantity: 36_000, estimated_quantity_unit: "seconds", planned_start_on: Date.new(2027, 1, 1), planned_end_on: Date.new(2027, 1, 31)).tap do |node|
      node.materials.create!(title: "Survey licence", unit_cost: 200, quantity: 1, currency: "EUR")
    end
  end
  let!(:pipeline) do
    create(:workflow_node, workflow: workflow, node_type: tool, custom_rate_amount: 15_000, custom_rate_unit: "per_use", custom_rate_currency: "JPY",
      planned_start_on: Date.new(2027, 2, 1), planned_end_on: Date.new(2027, 2, 28))
  end

  let(:totals_query) do
    "query($id: ID!) { workflow(id: $id) { currency exchangeRates { currency rate }
      estimate { currency totals { currency amount } convertedTotal { currency amount } convertedMaterialTotal { currency amount } missingExchangeRates }
      costSchedule(granularity: MONTH) { unscheduledConvertedTotal { amount }
        periods { startsOn convertedTotal { currency amount } convertedCategoryTotals { category currency amount } } } } }"
  end
  let(:set_rate) { "mutation($w: ID!, $c: String!, $r: Decimal!) { setExchangeRate(workflowId: $w, currency: $c, rate: $r) { currency rate } }" }
  let(:save) { "mutation($id: ID!, $currency: String!, $lock: Int!) { saveWorkflow(id: $id, name: \"Plan\", currency: $currency, lockVersion: $lock) { currency } }" }

  def totals = gql_data(totals_query, id: workflow.id)["workflow"]
  def rate!(currency, rate) = gql_data(set_rate, w: workflow.id, c: currency, r: rate)["setExchangeRate"]

  before { sign_in(owner) }

  it "lists the active ISO 4217 currencies with their minor units" do
    currencies = gql_data("{ currencies { code minorUnits } }")["currencies"].to_h { |c| [c["code"], c["minorUnits"]] }
    expect(currencies).to include("USD" => 2, "EUR" => 2, "JPY" => 0, "KRW" => 0, "KWD" => 3, "BHD" => 3, "INR" => 2, "BRL" => 2)
    expect(currencies.size).to eq(156)
    expect(currencies).not_to include("XAU", "XTS", "HRK") # a metal, a testing code, and a withdrawn currency
  end

  it "rounds to each currency's smallest unit" do
    expect([Currencies.round("1.005", "USD"), Currencies.round("1499.5", "JPY"), Currencies.round("2.0005", "KWD")])
      .to eq([BigDecimal("1.01"), BigDecimal("1500"), BigDecimal("2.001")])
  end

  it "rejects codes that are not ISO 4217 currencies, wherever a currency is set" do
    body = gql(save, id: workflow.id, currency: "ABC", lock: workflow.lock_version)
    expect(body.dig("errors", 0, "message")).to eq("Currency “ABC” is not an ISO 4217 currency code")
    body = gql("mutation($w: ID!, $n: ID!) { setWorkflowNodeCustomRate(workflowId: $w, nodeId: $n, amount: \"5\", unit: PER_USE, currency: \"EUROS\") { id } }", w: workflow.id, n: pipeline.id)
    expect(body.dig("errors", 0, "message")).to eq("Custom rate currency “EUROS” is not an ISO 4217 currency code")
    body = gql("mutation($w: ID!, $n: ID!) { addWorkflowNodeMaterial(workflowId: $w, nodeId: $n, title: \"Cable\", unitCost: \"5\", currency: \"XYZ\") { id } }", w: workflow.id, n: pipeline.id)
    expect(body.dig("errors", 0, "message")).to eq("Currency “XYZ” is not an ISO 4217 currency code")
  end

  it "keeps each currency's total apart and gives no converted total until every currency has a rate" do
    result = totals
    expect(result["estimate"]["totals"]).to eq([{ "currency" => "EUR", "amount" => "200.0" }, { "currency" => "JPY", "amount" => "15000.0" }, { "currency" => "USD", "amount" => "500.0" }])
    expect(result["estimate"]).to include("currency" => "USD", "convertedTotal" => nil, "missingExchangeRates" => %w[EUR JPY])
    expect(result["costSchedule"]["periods"].map { |p| p["convertedTotal"] }).to eq([nil, nil])

    rate!("EUR", "1.1")
    expect(totals["estimate"]).to include("convertedTotal" => nil, "missingExchangeRates" => ["JPY"])
  end

  it "converts the estimate and every period into the project currency once rates are set" do
    rate!("EUR", "1.1")
    expect(rate!("jpy", "0.0067")).to eq([{ "currency" => "EUR", "rate" => "1.1" }, { "currency" => "JPY", "rate" => "0.0067" }])

    estimate = totals["estimate"]
    expect(estimate).to include("convertedTotal" => { "currency" => "USD", "amount" => "820.5" }, # 500 + 200 × 1.1 + 15,000 × 0.0067
                                "convertedMaterialTotal" => { "currency" => "USD", "amount" => "220.0" }, "missingExchangeRates" => [])
    january, february = totals["costSchedule"]["periods"]
    expect(january["convertedCategoryTotals"]).to eq([{ "category" => "HUMAN", "currency" => "USD", "amount" => "500.0" },
                                                      { "category" => "MATERIAL", "currency" => "USD", "amount" => "220.0" }])
    expect(february["convertedCategoryTotals"]).to eq([{ "category" => "AGENTIC", "currency" => "USD", "amount" => "100.5" }])
    expect([january, february].map { |p| p["convertedTotal"]["amount"] }).to eq(%w[720.0 100.5])
  end

  it "validates exchange rates and removes them" do
    body = gql(set_rate, w: workflow.id, c: "USD", r: "1")
    expect(body.dig("errors", 0, "message")).to eq("Currency is already the project's currency")
    body = gql(set_rate, w: workflow.id, c: "EUR", r: "0")
    expect(body.dig("errors", 0, "message")).to eq("Exchange rate must be greater than 0")
    rate!("EUR", "1.1"); rate!("EUR", "1.08")
    expect(workflow.exchange_rates.reload.map { |r| [r.currency, r.rate] }).to eq([["EUR", BigDecimal("1.08")]])
    remaining = gql_data("mutation($w: ID!) { removeExchangeRate(workflowId: $w, currency: \"EUR\") { currency } }", w: workflow.id)
    expect(remaining["removeExchangeRate"]).to eq([])
  end

  it "re-expresses the rates when the project changes to a currency that has one" do
    rate!("EUR", "1.1"); rate!("JPY", "0.0067")
    gql_data(save, id: workflow.id, currency: "EUR", lock: workflow.lock_version)
    result = totals
    expect(result["exchangeRates"]).to eq([{ "currency" => "JPY", "rate" => "0.006090909091" }, { "currency" => "USD", "rate" => "0.909090909091" }])
    expect(BigDecimal(result["estimate"]["convertedTotal"]["amount"])).to be_within(BigDecimal("0.000001")).of(BigDecimal("820.5") / BigDecimal("1.1"))
    expect(result["estimate"]["convertedTotal"]["currency"]).to eq("EUR")
  end

  it "drops the rates when the new currency has none, since they can no longer be related to it" do
    rate!("EUR", "1.1")
    gql_data(save, id: workflow.id, currency: "GBP", lock: workflow.lock_version)
    expect(totals).to include("exchangeRates" => [])
    expect(totals["estimate"]["missingExchangeRates"]).to eq(%w[EUR JPY USD])
  end

  describe "importing a mixed-currency project" do
    let(:import) do
      "mutation($project: ImportProjectInput, $nodes: [ImportNodeInput!]!) { importWorkflow(project: $project, nodes: $nodes, connections: []) {
        id currency exchangeRates { currency rate } estimate { convertedTotal { currency amount } } } }"
    end
    let(:nodes) { [{ clientKey: "a", typeKey: "ml_pipeline", customRate: { amount: "1000", unit: "per_use", currency: "INR" } }] }

    it "brings the file's exchange rates with it" do
      result = gql_data(import, project: { name: "Hub", currency: "eur", exchangeRates: [{ currency: "INR", rate: "0.011" }] }, nodes: nodes)["importWorkflow"]
      expect(result).to include("currency" => "EUR", "exchangeRates" => [{ "currency" => "INR", "rate" => "0.011" }],
                                "estimate" => { "convertedTotal" => { "currency" => "EUR", "amount" => "11.0" } })
    end

    it "keeps the file's order of elements and connections, so an export lists them as they came" do
      many = Array.new(40) { |i| { clientKey: "e#{i}", typeKey: "ml_pipeline" } }
      links = Array.new(39) { |i| { from: "e#{i}", to: "e#{i + 1}" } }
      query = "mutation($project: ImportProjectInput, $nodes: [ImportNodeInput!]!, $connections: [ImportConnectionInput!]!) {
        importWorkflow(project: $project, nodes: $nodes, connections: $connections) { nodes { clientKey } connections { fromNodeId } } }"
      result = gql_data(query, project: { name: "Ordered" }, nodes: many, connections: links)["importWorkflow"]
      expect(result["nodes"].map { |n| n["clientKey"] }).to eq(Array.new(40) { |i| "e#{i}" })
      ids = Workflow.find_by!(name: "Ordered").workflow_nodes.to_h { |n| [n.id, n.client_key] }
      expect(result["connections"].map { |c| ids[c["fromNodeId"]] }).to eq(Array.new(39) { |i| "e#{i}" })
    end

    it "reports bad and repeated rates and saves nothing" do
      rates = [{ currency: "INR", rate: "0.011" }, { currency: "INR", rate: "0.012" }, { currency: "QQQ", rate: "2" }, { currency: "GBP", rate: "-1" }]
      body = gql(import, project: { name: "Hub", currency: "EUR", exchangeRates: rates }, nodes: nodes)
      expect(body.dig("errors", 0, "extensions", "details")).to eq([
        "Exchange rate 3 (QQQ): Currency “QQQ” is not an ISO 4217 currency code",
        "Exchange rate 4 (GBP): Exchange rate must be greater than 0",
        "The file gives more than one exchange rate for INR"
      ])
      expect(Workflow.where(name: "Hub")).to be_empty
    end
  end
end
