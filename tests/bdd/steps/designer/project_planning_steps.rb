def catalog_type(key, **attrs)
  NodeType.find_or_create_by!(key: key) { |type| type.assign_attributes(label: key.humanize, palette_group: "Test", **attrs) }
end

Given("a project planned from {word} to {word}") do |from, to|
  @workflow = create(:workflow, planned_start_on: Date.parse(from), planned_end_on: Date.parse(to))
end

Given("a researcher at {float} {word} per hour for {int} hours from {word} to {word}") do |amount, currency, hours, from, to|
  type = catalog_type("researcher", resource_kind: "human", default_rate_unit: "per_hour")
  @workflow.workflow_nodes.create!(node_type: type, client_key: "researcher-#{SecureRandom.hex(3)}",
    custom_rate_amount: amount.to_d, custom_rate_unit: "per_hour", custom_rate_currency: currency,
    estimated_quantity: hours * 3600, estimated_quantity_unit: "seconds",
    planned_start_on: Date.parse(from), planned_end_on: Date.parse(to))
end

Given("an ML pipeline at {int} {word} per use from {word} to {word}") do |amount, currency, from, to|
  type = catalog_type("ml_pipeline", resource_kind: "agentic")
  @workflow.workflow_nodes.create!(node_type: type, client_key: "ml-#{SecureRandom.hex(3)}",
    custom_rate_amount: amount, custom_rate_unit: "per_use", custom_rate_currency: currency,
    planned_start_on: Date.parse(from), planned_end_on: Date.parse(to))
end

Given("a text box on the canvas") do
  type = catalog_type("text_box", resource_kind: "annotation", allows_custom_rate: false)
  @workflow.workflow_nodes.create!(node_type: type, client_key: "label", title: "Agentic layer")
end

When("I view the monthly cost schedule") do
  @schedule = ProjectCostSchedule.call(@workflow, granularity: "month")
end

def period_for(month_name)
  @schedule.periods.find { |period| period.starts_on.strftime("%B") == month_name } || raise("no period for #{month_name}")
end

Then("{word} shows {int} {word} of {word} cost") do |month, amount, currency, kind|
  totals = period_for(month).category_totals.select { |t| t[:category] == kind && t[:currency] == currency }
  expect(totals.sum { |t| t[:amount] }).to eq(amount.to_d)
end

Then("{word} shows no cost") do |month|
  expect(period_for(month).totals).to be_empty
end

Then("the estimate reports zero priced and zero unpriced elements") do
  expect(@estimate).to include(priced_node_count: 0, unpriced_node_count: 0)
end
