def import_file(nodes)
  planning_type("researcher", resource_kind: "human", default_rate_unit: "per_hour")
  NodeType.find_or_create_by!(key: "quanta_porto") { |type| type.assign_attributes(label: "Quanta Porto", palette_group: "Quanta", is_quanta: true, allows_custom_rate: false) }
  WorkflowImport.call!(user: @owner, project: { name: "Imported plan" }, nodes: nodes,
    connections: [{ from: "lead", to: "agent", type: "orange_flow", dependency: "finish_to_start" }])
rescue WorkflowImport::Invalid => e
  @import_error = e
end

When("I import a file with a researcher, a Quanta Porto agent, and a finish-before connection between them") do
  import_file([{ client_key: "lead", type_key: "researcher", custom_rate: { amount: "4500", unit: "per_project", currency: "USD" } },
               { client_key: "agent", type_key: "quanta_porto" }])
end

When("I import a file whose third element has the date {string}") do |date|
  import_file([{ client_key: "lead", type_key: "researcher" }, { client_key: "agent", type_key: "quanta_porto" },
               { client_key: "typo", type_key: "researcher", planned_start_on: date, planned_end_on: date }])
end

Then("a project named {string} exists with {int} elements and {int} connection(s)") do |name, nodes, connections|
  project = @owner.workflows.find_by!(name: name)
  expect([project.workflow_nodes.count, project.workflow_connections.count]).to eq([nodes, connections])
end

Then("the import is rejected listing {string}") { |detail| expect(@import_error&.details).to include(detail) }
Then("no project named {string} exists") { |name| expect(Workflow.where(name: name)).to be_empty }
Then("no elements or connections were saved") { expect([WorkflowNode.count, WorkflowConnection.count]).to eq([0, 0]) }
