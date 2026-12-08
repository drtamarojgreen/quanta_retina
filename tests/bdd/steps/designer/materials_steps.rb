def ml_pipeline_element = @workflow.workflow_nodes.joins(:node_type).find_by!(node_types: { key: "ml_pipeline" })

When("the ML pipeline needs {int} {string} materials at {int} {word} each, described as {string}") do |quantity, title, unit_cost, currency, description|
  @material = ml_pipeline_element.materials.create!(title: title, description: description, unit_cost: unit_cost, currency: currency, quantity: quantity)
end

Then("the material is stored with its title, description, unit cost, and quantity") do
  stored = WorkflowNodeMaterial.find(@material.id)
  expect(stored).to have_attributes(title: "EEG headset", description: "Research-grade, 32 channels", unit_cost: 350, quantity: 4, currency: "USD")
  expect(stored.cost).to eq(1400)
end

Then("the project estimate is {int} {word}, of which {int} {word} is materials") do |total, currency, materials, _currency|
  estimate = @workflow.reload.estimate
  expect(estimate[:totals]).to eq([{ currency: currency, amount: total.to_d }])
  expect(estimate[:material_totals]).to eq([{ currency: currency, amount: materials.to_d }])
end

Then("{word} shows {float} {word} of material cost") do |month, amount, currency|
  @schedule = ProjectCostSchedule.call(@workflow)
  totals = period_for(month).category_totals.select { |t| t[:category] == "material" && t[:currency] == currency }
  expect(totals.sum { |t| t[:amount] }).to eq(amount.to_d)
end

When("I try to add a material to the text box") do
  label = @workflow.workflow_nodes.joins(:node_type).find_by!(node_types: { key: "text_box" })
  @material = label.materials.build(title: "Paper", unit_cost: 1)
end

Then("the material is rejected with {string}") do |message|
  expect(@material).not_to be_valid
  expect(@material.errors.full_messages).to include(message)
end
