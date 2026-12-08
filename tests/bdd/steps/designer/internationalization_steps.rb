LANGUAGES = { "Spanish" => "es", "French" => "fr", "English" => "en" }.freeze

Given("my preferred language is {word}") do |language|
  @locale = I18nLocale.negotiate("#{LANGUAGES.fetch(language)};q=1.0")
end

When("I save a project whose planned end comes before its start") do
  I18n.with_locale(@locale) do
    workflow = Workflow.new(owner: create(:user), name: "Plan", planned_start_on: Date.new(2027, 2, 1), planned_end_on: Date.new(2027, 1, 1))
    workflow.valid?
    @messages = workflow.errors.full_messages
  end
end

Then("I am told {string}") { |message| expect(@messages).to include(message) }

Then("the researcher component is called {string}") do |label|
  type = NodeType.find_or_create_by!(key: "researcher") do |t|
    t.assign_attributes(label: "Researcher", palette_group: "Human resources", resource_kind: "human", label_translations: { "es" => "Investigador" })
  end
  I18n.with_locale(@locale) { expect(type.localized_label).to eq(label) }
end

Then("a component without a Spanish name keeps its English name") do
  type = NodeType.find_or_create_by!(key: "quanta_porto") { |t| t.assign_attributes(label: "Quanta Porto", palette_group: "Quanta", is_quanta: true, allows_custom_rate: false) }
  I18n.with_locale(@locale) { expect(type.localized_label).to eq("Quanta Porto") }
end
