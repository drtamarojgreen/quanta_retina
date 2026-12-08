def ensure_quanta_type(key)
  NodeType.find_or_create_by!(key: key) { |type| type.label = key.humanize; type.is_quanta = true; type.allows_custom_rate = false }
end

Given("an administrator published {word} at {float} {word} per {word}") do |key, amount, currency, unit|
  @admin = create(:user, role: "admin")
  @owner = create(:user)
  @workflow = create(:workflow, owner: @owner)
  @type = ensure_quanta_type(key)
  @rate = PublishStandardRate.call!(actor: @admin, node_type_key: key, amount: amount.to_s,
    unit: "per_#{unit}", currency: currency, effective_at: Time.current)
end

Given("I am signed in as a workflow editor") do
  @owner ||= create(:user)
  @workflow ||= create(:workflow, owner: @owner)
end

When("I add {word} with an estimate of {int} tokens") do |key, quantity|
  type = ensure_quanta_type(key)
  @node = @workflow.workflow_nodes.create!(node_type: type, client_key: "bdd-node", title: key,
    standard_rate: type.current_standard_rate, estimated_quantity: quantity, estimated_quantity_unit: "tokens")
  @estimate = NodeEstimateCalculator.call(@node)
end

Then("the node shows a standard rate of {float} {word} per {word}") do |amount, currency, unit|
  expect(@node.effective_rate[:amount].to_d).to eq(amount.to_d)
  expect(@node.effective_rate[:currency]).to eq(currency)
  expect(@node.effective_rate[:unit]).to eq("per_#{unit}")
  expect(@node.effective_rate[:source]).to eq("standard")
end

Then("its estimated cost is {int} {word}") do |amount, currency|
  expect(@estimate.cost).to eq(amount.to_d)
  expect(@estimate.currency).to eq(currency)
end

Then("the rate is read only") do
  expect(@node.node_type.is_quanta?).to be(true)
  expect(@node.node_type.allows_custom_rate?).to be(false)
end

Given("a workflow node uses standard rate version 1") do
  @admin = create(:user, role: "admin")
  @owner = create(:user)
  @workflow = create(:workflow, owner: @owner)
  @type = ensure_quanta_type("quanta_porto")
  @rate = PublishStandardRate.call!(actor: @admin, node_type_key: @type.key, amount: "0.01", unit: "per_token", currency: "USD", effective_at: Time.current)
  @node = @workflow.workflow_nodes.create!(node_type: @type, client_key: "pinned", standard_rate: @rate)
end

When("an administrator publishes standard rate version 2") do
  @next_rate = PublishStandardRate.call!(actor: @admin, node_type_key: @type.key, amount: "0.02", unit: "per_token", currency: "USD", effective_at: @rate.effective_at + 1.second)
end

Then("the node still uses version 1") do
  expect(@node.reload.standard_rate.version).to eq(1)
end

When("I explicitly refresh the node rate") do
  travel_to(@next_rate.effective_at + 1.second) { @node.update!(standard_rate: @type.current_standard_rate) }
end

Then("the node uses version 2") do
  expect(@node.reload.standard_rate.version).to eq(2)
end

Given("a workflow node has no configured rate") do
  @workflow = create(:workflow)
  @node = create(:workflow_node, workflow: @workflow, node_type: create(:node_type))
end

When("I view the workflow estimate") do
  @estimate = NodeEstimateCalculator.workflow(@workflow.workflow_nodes)
end

Then("the node says {string}") do |text|
  expect(NodeEstimateCalculator.call(@node).status).to eq("MISSING_RATE") if text == "Rate not configured"
end

Then("the estimate reports one unpriced node") do
  expect(@estimate[:unpriced_node_count]).to eq(1)
end

Given("reactome_layer has a custom rate of {int} {word} per hour") do |amount, currency|
  @workflow = create(:workflow)
  type = NodeType.find_or_create_by!(key: "reactome_layer") { |node_type| node_type.label = "Reactome Layer"; node_type.allows_custom_rate = true }
  @node = @workflow.workflow_nodes.create!(node_type: type, client_key: "reactome", custom_rate_amount: amount,
    custom_rate_unit: "per_hour", custom_rate_currency: currency)
end

When("I estimate {int} seconds") do |seconds|
  @node.update!(estimated_quantity: seconds, estimated_quantity_unit: "seconds")
  @estimate = NodeEstimateCalculator.call(@node)
end

Then("the node estimated cost is {int} {word}") do |amount, currency|
  expect(@estimate.cost).to eq(amount.to_d)
  expect(@estimate.currency).to eq(currency)
end

Given("the demo's compiled scripts in docs\\/js") do
  @demo_scripts = Dir[File.expand_path("../../../../docs/js/*.js", __dir__)]
  expect(@demo_scripts.map { |path| File.basename(path) }).to include("editor.js", "demo_features.js")
end

Then("none of them call the Rails backend or the frontend server") do
  calls = @demo_scripts.flat_map { |path| File.read(path).scan(%r{fetch\(|XMLHttpRequest|/graphql|/session|/api/}) }
  expect(calls).to eq([])
end
When("I open docs\\/index.html as a local file") { @demo_path = File.expand_path("../../../../docs/index.html", __dir__) }
Then("the demonstration designer displays its palette and canvas") do
  source = File.read(@demo_path)
  expect(source).to include("class=\"palette\"", "id=\"canvas\"")
end
