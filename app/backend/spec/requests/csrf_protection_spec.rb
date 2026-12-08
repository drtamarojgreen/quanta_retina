require "rails_helper"

RSpec.describe "CSRF protection", type: :request do
  around do |example|
    original = ActionController::Base.allow_forgery_protection
    ActionController::Base.allow_forgery_protection = true
    example.run
  ensure
    ActionController::Base.allow_forgery_protection = original
  end

  let(:user) { create(:user) }
  let(:query) { { query: "{ workflows { id } }" } }

  before { post "/session", params: { email: user.email, password: "secure-password" }, as: :json }

  it "rejects a signed-in GraphQL request without the session's CSRF token" do
    post "/graphql", params: query, as: :json
    expect(response).to have_http_status(:unprocessable_content)
  end

  it "accepts a signed-in GraphQL request with the CSRF token from sign-in" do
    token = JSON.parse(response.body).fetch("csrfToken")
    post "/graphql", params: query, headers: { "X-CSRF-Token" => token }, as: :json
    expect(response).to have_http_status(:ok)
    expect(JSON.parse(response.body).dig("data", "workflows")).to eq([])
  end

  it "does not apply to the bearer-token chat API" do
    chat_user = create(:chat_user)
    get "/api/rooms", headers: { "Authorization" => "Bearer #{chat_user.api_token}" }
    expect(response).to have_http_status(:ok)
  end
end
