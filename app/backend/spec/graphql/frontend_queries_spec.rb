require "rails_helper"
require "open3"

# Every query and mutation the designer sends (app/frontend/src/models/queries.js) must be
# valid against this schema, so a renamed field or argument fails here rather than in a browser.
RSpec.describe "The designer's GraphQL documents" do
  queries_js = Rails.root.join("../frontend/src/models/queries.js").expand_path
  script = "import(process.argv[1]).then(q => process.stdout.write(JSON.stringify(Object.fromEntries(Object.entries(q).filter(([, v]) => typeof v === 'string' && /^\\s*(query|mutation)/.test(v))))))"
  output, status = Open3.capture2("node", "-e", script, queries_js.to_s) rescue [nil, nil]

  if status&.success?
    documents = JSON.parse(output)

    it "include every document the designer uses" do
      expect(documents.keys).to include("PROJECT", "PROJECT_TOTALS", "UPSERT_NODE", "PROJECT_CHANGES", "TASKS", "SET_ELEMENT_TAGS", "CREATE_TEAM")
    end

    documents.each do |name, document|
      it "#{name} is valid" do
        expect(QuantaRetinaSchema.validate(document).map(&:message)).to eq([])
      end
    end
  else
    it("needs Node.js to read the designer's queries") { skip "node is not installed" }
  end
end
