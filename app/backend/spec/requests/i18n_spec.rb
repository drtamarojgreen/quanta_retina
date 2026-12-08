require "rails_helper"

RSpec.describe "Internationalization", type: :request do
  let(:spanish) { { "Accept-Language" => "es-MX,es;q=0.9,en;q=0.5" } }
  let!(:researcher) do
    create(:node_type, key: "researcher", label: "Researcher", palette_group: "Human resources", resource_kind: "human",
      label_translations: { "es" => "Investigador" }, description: "Designs studies.", description_translations: { "es" => "Diseña estudios." })
  end
  let!(:quanta) { create(:node_type, key: "quanta_porto", label: "Quanta Porto", is_quanta: true, allows_custom_rate: false, description: "A local LLM framework.") }

  def gql_as(query, headers: spanish, **variables)
    post "/graphql", params: { query: query, variables: variables }, headers: headers, as: :json
    JSON.parse(response.body)
  end

  it "picks the best supported locale from Accept-Language and defaults to English" do
    expect(gql_as("{ workflows { id } }").dig("errors", 0, "message")).to eq("Debes iniciar sesión")
    expect(gql_as("{ workflows { id } }", headers: { "Accept-Language" => "fr-FR,de;q=0.8" }).dig("errors", 0, "message")).to eq("Sign in required")
    expect(gql_as("{ workflows { id } }", headers: {}).dig("errors", 0, "message")).to eq("Sign in required")
    expect(gql_as("{ workflows { id } }", headers: { "Accept-Language" => "fr;q=0.9, es;q=0.8" }).dig("errors", 0, "extensions", "code")).to eq("UNAUTHENTICATED")
  end

  context "signed in" do
    let(:owner) { create(:user) }

    before { sign_in(owner) }

    it "localizes catalog labels and descriptions, falling back to English" do
      types = gql_as("{ nodeTypes { key label description } }")["data"]["nodeTypes"].index_by { |t| t["key"] }
      expect(types["researcher"]).to include("label" => "Investigador", "description" => "Diseña estudios.")
      expect(types["quanta_porto"]).to include("label" => "Quanta Porto", "description" => "A local LLM framework.")
    end

    it "localizes validation messages, including the planning rules" do
      body = gql_as('mutation { saveWorkflow(name: "", plannedStartOn: "2027-02-01", plannedEndOn: "2027-01-01") { id } }')
      expect(body.dig("errors", 0, "message")).to eq("Nombre no puede estar en blanco, Fin previsto debe ser igual o posterior al inicio previsto")
      expect(body.dig("errors", 0, "extensions", "code")).to eq("VALIDATION_FAILED")
    end

    it "localizes every problem an import reports" do
      body = gql_as(<<~GQL, nodes: [{ clientKey: "a", typeKey: "time_machine" }, { clientKey: "b", typeKey: "researcher", plannedStartOn: "2027-02-30", plannedEndOn: "2027-03-01" }])
        mutation($nodes: [ImportNodeInput!]!) { importWorkflow(project: { name: "x" }, nodes: $nodes, connections: [{ from: "a", to: "nobody" }]) { id } }
      GQL
      expect(body.dig("errors", 0, "message")).to eq("La importación se canceló y no se guardó nada. Corrige estos problemas y vuelve a intentarlo.")
      expect(body.dig("errors", 0, "extensions", "details")).to eq([
        "Elemento 1 (a): tipo de componente desconocido “time_machine”",
        "Elemento 2 (b): el inicio previsto “2027-02-30” no es una fecha (usa AAAA-MM-DD)",
        "Conexión 1 (a → nobody): no hay ningún elemento con el id “nobody”"])
    end

    it "localizes schedule conflicts" do
      workflow = create(:workflow, owner: owner)
      design = create(:workflow_node, workflow: workflow, node_type: researcher, title: "Diseño", planned_start_on: Date.new(2027, 1, 4), planned_end_on: Date.new(2027, 1, 15))
      build = create(:workflow_node, workflow: workflow, node_type: researcher, title: "Construcción", planned_start_on: Date.new(2027, 1, 15), planned_end_on: Date.new(2027, 1, 29))
      body = gql_as("mutation($w: ID!, $a: ID!, $b: ID!) { createWorkflowConnection(workflowId: $w, fromNodeId: $a, toNodeId: $b, type: \"data_flow\", dependency: FINISH_TO_START) { scheduleConflict } }",
        w: workflow.id, a: design.id, b: build.id)
      expect(body.dig("data", "createWorkflowConnection", "scheduleConflict")).to eq("Construcción empieza el 2027-01-15, pero debe esperar a que Diseño termine el 2027-01-15")
    end
  end

  it "localizes the chat API's errors" do
    post "/api/login", params: { user_code: "TJG-0000-0000" }, headers: spanish, as: :json
    expect(JSON.parse(response.body)["detail"]).to eq("Código de usuario no encontrado")
    get "/api/rooms", headers: spanish
    expect(JSON.parse(response.body)["detail"]).to eq("No has iniciado sesión")
  end

  it "keeps every backend message in both locales, with the same parameters" do
    flatten = lambda do |hash, prefix = nil|
      hash.flat_map { |key, value| value.is_a?(Hash) ? flatten.call(value, [prefix, key].compact.join(".")) : [[[prefix, key].compact.join("."), value]] }
    end
    en = flatten.call(YAML.load_file(Rails.root.join("config/locales/en.yml"))["en"]).to_h
    es = flatten.call(YAML.load_file(Rails.root.join("config/locales/es.yml"))["es"]).to_h
    expect(es.keys.sort).to eq(en.keys.sort)
    en.each { |key, text| expect(es[key].to_s.scan(/%\{(\w+)\}/).sort).to eq(text.to_s.scan(/%\{(\w+)\}/).sort), key }
  end
end
