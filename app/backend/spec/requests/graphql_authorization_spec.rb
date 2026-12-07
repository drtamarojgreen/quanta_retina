require "rails_helper"

RSpec.describe "GraphQL authorization", type: :request do
  it "requires authentication for workflow queries" do
    workflow = create(:workflow)
    post "/graphql", params: { query: "query($id: ID!) { workflow(id: $id) { id } }", variables: { id: workflow.id } }, as: :json
    expect(response).to have_http_status(:ok)
    expect(JSON.parse(response.body).dig("errors", 0, "extensions", "code")).to eq("UNAUTHENTICATED")
  end

  it "does not reveal a workflow to an unrelated signed-in user" do
    owner = create(:user); outsider = create(:user); workflow = create(:workflow, owner: owner)
    post "/session", params: { email: outsider.email, password: "secure-password" }, as: :json
    token = JSON.parse(response.body).fetch("csrfToken")
    post "/graphql", params: { query: "query($id: ID!) { workflow(id: $id) { id } }", variables: { id: workflow.id } }, as: :json, headers: { "X-CSRF-Token" => token }
    expect(response).to have_http_status(:ok)
    expect(JSON.parse(response.body).dig("errors", 0, "extensions", "code")).to eq("NOT_FOUND")
  end
end
