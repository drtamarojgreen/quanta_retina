require "rails_helper"

RSpec.describe "Designer session", type: :request do
  it "reports the signed-in user and a CSRF token so a reloaded page stays signed in" do
    get "/session"
    expect(response).to have_http_status(:no_content)

    user = create(:user)
    post "/session", params: { email: user.email, password: "secure-password" }, as: :json
    get "/session"
    expect(response).to have_http_status(:ok)
    expect(JSON.parse(response.body)).to include("id" => user.id, "email" => user.email, "role" => "member", "csrfToken" => a_string_matching(%r{\A[A-Za-z0-9_+/=-]{40,}\z}))

    delete "/session"
    get "/session"
    expect(response).to have_http_status(:no_content)
  end
end
