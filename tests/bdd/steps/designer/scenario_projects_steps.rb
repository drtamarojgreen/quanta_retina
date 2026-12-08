EXAMPLES = File.expand_path("../../../../app/frontend/public/examples", __dir__)

# Turns an example file (the designer's export format) into WorkflowImport input.
def import_example(name)
  CatalogLoader.load!
  data = JSON.parse(File.read(File.join(EXAMPLES, "#{name}.json")))
  nodes = data["nodes"].map do |n|
    { client_key: n["id"], type_key: n["type"], title: n["title"], position_x: n["left"].to_f.to_s, position_y: n["top"].to_f.to_s,
      planned_start_on: n["plannedStartOn"], planned_end_on: n["plannedEndOn"], estimated_quantity: n["estimatedQuantity"],
      estimated_quantity_unit: n["estimatedQuantityUnit"],
      custom_rate: n["customRate"]&.then { |r| { amount: r["amount"], unit: r["unit"], currency: r["currency"] } },
      materials: (n["materials"] || []).map { |m| { title: m["title"], description: m["description"], unit_cost: m["unitCost"], currency: m["currency"], quantity: m["quantity"] } } }
  end
  connections = data["connections"].map { |c| { from: c["from"], to: c["to"], type: c["type"], dependency: c["dependency"] } }
  project = data["project"]
  @workflow = WorkflowImport.call!(user: create(:user), nodes: nodes, connections: connections,
    project: { name: project["name"], description: project["description"], currency: project["currency"],
               planned_start_on: project["plannedStartOn"], planned_end_on: project["plannedEndOn"],
               exchange_rates: (project["exchangeRates"] || []).map { |r| { currency: r["currency"], rate: r["rate"] } } })
end

def category_totals
  @category_totals ||= ProjectCostSchedule.call(@workflow).periods.flat_map(&:category_totals)
                                          .group_by { |t| t[:category] }.transform_values { |rows| rows.sum { |t| t[:amount] } }
end

Given("the {string} example project is imported") do |name|
  I18n.with_locale(@locale || :en) { import_example(name) }
end

Then("it has {int} elements and {int} connections") do |elements, connections|
  expect([@workflow.workflow_nodes.count, @workflow.workflow_connections.count]).to eq([elements, connections])
end

Then("it plans {int} people, {int} agentic components, and {int} annotation(s)") do |people, agentic, annotations|
  kinds = @workflow.workflow_nodes.joins(:node_type).group("node_types.resource_kind").count
  expect(kinds).to eq("human" => people, "agentic" => agentic, "annotation" => annotations)
end

Then("its materials cost {float} {word}") do |amount, currency|
  expect(@workflow.estimate[:material_totals]).to eq([{ currency: currency, amount: amount.to_d }])
end

Then("people cost {float} {word} and agentic components {float} {word}") do |people, _c1, agentic, _c2|
  expect(category_totals.slice("human", "agentic")).to eq("human" => people.to_d, "agentic" => agentic.to_d)
end

Then("the estimate totals {float} {word}") do |amount, currency|
  expect(@workflow.estimate[:totals]).to eq([{ currency: currency, amount: amount.to_d }])
end

Then("{int} standard-cost components are unpriced until an administrator publishes their rates") do |count|
  unpriced = @workflow.workflow_nodes.includes(:node_type, :standard_rate, :materials).select { |n| NodeEstimateCalculator.call(n).status == "MISSING_RATE" }
  expect(unpriced.map { |n| n.node_type.is_quanta? }).to eq([true] * count)
end

Then("people account for more than two thirds of the estimated cost") do
  expect(category_totals["human"] / category_totals.values.sum).to be > Rational(2, 3)
end

Then("the only schedule conflict is {string}") do |message|
  conflicts = @workflow.workflow_connections.includes(from_node: :node_type, to_node: :node_type).filter_map(&:schedule_conflict)
  expect(conflicts).to eq([message])
end

Then("the plan has no schedule conflicts") do
  expect(@workflow.workflow_connections.includes(from_node: :node_type, to_node: :node_type).filter_map(&:schedule_conflict)).to eq([])
end

Then("every element is planned inside the project window") do
  outside = @workflow.workflow_nodes.where.not(planned_start_on: nil)
                     .where("planned_start_on < ? OR planned_end_on > ?", @workflow.planned_start_on, @workflow.planned_end_on)
  expect(outside.pluck(:title)).to eq([])
end

Then("August 2027 is the most expensive month") do
  periods = ProjectCostSchedule.call(@workflow).periods
  busiest = periods.max_by { |p| p.totals.sum { |t| t[:amount] } }
  expect(busiest.starts_on).to eq(Date.new(2027, 8, 1))
end

Then("the vision model component is called {string}") do |label|
  I18n.with_locale(@locale) { expect(NodeType.find_by!(key: "vision_model").localized_label).to eq(label) }
end

Then("its costs are kept apart by currency: {}") do |list|
  expected = list.split(/, | and /).map { |item| amount, currency = item.split; { currency: currency, amount: amount.delete(",").to_d } }
  expect(@workflow.estimate[:totals]).to eq(expected.sort_by { |row| row[:currency] })
end

Then("at its exchange rates the whole project costs {float} {word}, of which materials {float} {word}") do |total, currency, materials, materials_currency|
  estimate = @workflow.reload.estimate
  expect([estimate[:converted_total], estimate[:converted_material_total]]).to eq([{ currency: currency, amount: total.to_d }, { currency: materials_currency, amount: materials.to_d }])
end

Then("every month of the schedule has a total in {word}") do |currency|
  periods = ProjectCostSchedule.call(@workflow.reload).periods
  expect(periods.size).to eq(6) # May to October
  expect(periods.map { |period| period.converted_total&.fetch(:currency) }).to eq([currency] * periods.size)
end

When("the project's currency changes to {word}") do |currency|
  @workflow.update!(currency: currency)
end

Then("1 {word} is worth {float} {word} and 1 {word} {float} {word}") do |first, first_rate, _c1, second, second_rate, _c2|
  rates = @workflow.exchange_rates.reload.to_h { |rate| [rate.currency, rate.rate] }
  expect([rates[first], rates[second]]).to eq([first_rate.to_d, second_rate.to_d])
end

Then("the whole project costs about {float} {word}") do |amount, currency|
  converted = @workflow.reload.estimate[:converted_total]
  expect(converted[:currency]).to eq(currency)
  expect(converted[:amount]).to be_within(BigDecimal("0.01")).of(amount.to_d)
end

When("the project drops its exchange rate for {word}") do |currency|
  @workflow.exchange_rates.where(currency: currency).delete_all
end

Then("there is no total in {word}, and {word} needs an exchange rate") do |_currency, missing|
  estimate = @workflow.reload.estimate
  expect([estimate[:converted_total], estimate[:missing_exchange_rates]]).to eq([nil, [missing]])
end
