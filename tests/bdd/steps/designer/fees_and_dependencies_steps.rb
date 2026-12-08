def planning_type(key, **attrs)
  NodeType.find_or_create_by!(key: key) { |type| type.assign_attributes(label: key.humanize, palette_group: "Test", **attrs) }
end

def element(title) = (@elements ||= {})[title] ||= @workflow.workflow_nodes.create!(node_type: planning_type("ml_pipeline"), client_key: title.parameterize, title: title)

Given("a researcher charged {int} {word} per project for {int} hours of planned effort") do |amount, currency, hours|
  @researcher = @workflow.workflow_nodes.create!(node_type: planning_type("researcher", resource_kind: "human", default_rate_unit: "per_hour"),
    client_key: "researcher", custom_rate_amount: amount, custom_rate_unit: "per_project", custom_rate_currency: currency,
    estimated_quantity: hours * 3600, estimated_quantity_unit: "seconds")
end

When("I estimate the researcher") { @estimate = NodeEstimateCalculator.call(@researcher) }

Then("the researcher costs {int} {word} regardless of the hours") do |amount, currency|
  expect(@estimate.to_h).to include(status: "PRICED", cost: amount.to_d, currency: currency, quantity_unit: "project")
end

When("I try to charge a researcher {float} {word} per token") do |amount, currency|
  @node = @workflow.workflow_nodes.new(node_type: planning_type("researcher", resource_kind: "human"), client_key: "r",
    custom_rate_amount: amount.to_d, custom_rate_unit: "per_token", custom_rate_currency: currency)
end

Then("the cost is rejected with {string}") do |message|
  expect(@node).not_to be_valid
  expect(@node.errors.full_messages.join).to include(message)
end

Given("{string} is planned from {word} to {word}") do |title, from, to|
  element(title).update!(planned_start_on: Date.parse(from), planned_end_on: Date.parse(to))
end

When("{string} is replanned from {word} to {word}") do |title, from, to|
  element(title).update!(planned_start_on: Date.parse(from), planned_end_on: Date.parse(to))
end

Given("{string}, {string} and {string} are in the project") { |*titles| titles.each { |title| element(title) } }

def connect(from, to, dependency)
  @connection = @workflow.workflow_connections.create!(from_node: element(from), to_node: element(to), connection_type: "data_flow", dependency: dependency)
end

When("{string} must finish before {string} starts") { |from, to| connect(from, to, "finish_to_start") }
When("{string} runs concurrently with {string}") { |from, to| connect(from, to, "concurrent") }

Then("the connection reports {string}") { |text| expect(@connection.reload.schedule_conflict).to eq(text) }
Then("the connection reports no conflict") { expect(@connection.reload.schedule_conflict).to be_nil }

When("I try to make {string} finish before {string} starts") do |from, to|
  @connection = @workflow.workflow_connections.new(from_node: element(from), to_node: element(to), connection_type: "data_flow", dependency: "finish_to_start")
end

Then("the connection is rejected as a circular finish-before chain") do
  expect(@connection).not_to be_valid
  expect(@connection.errors[:dependency]).to include("would create a circular finish-before chain")
end

def bill_researcher(share)
  RecordResourceUsage.call!(workflow_node: @researcher, execution_id: SecureRandom.uuid, quantity: share,
                            occurred_at: Time.current, idempotency_key: "bill-#{SecureRandom.hex(4)}")
end

When("half of the researcher's fee is billed twice") { 2.times { bill_researcher("0.5") } }

Then("{int} {word} has been billed for the researcher") do |amount, currency|
  expect(@researcher.resource_usages.where(currency: currency).sum(:cost_amount)).to eq(amount)
end

Then("billing another share of the researcher's fee is refused") do
  expect { bill_researcher("0.1") }.to raise_error(ArgumentError, /more than the whole project fee/)
end
