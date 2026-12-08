module GraphqlHelpers
  def sign_in(user, password: "secure-password")
    post "/session", params: { email: user.email, password: password }, as: :json
    expect(response).to have_http_status(:ok)
  end

  def gql(query, **variables)
    post "/graphql", params: { query: query, variables: variables }, as: :json
    expect(response).to have_http_status(:ok)
    JSON.parse(response.body)
  end

  def gql_data(query, **variables)
    body = gql(query, **variables)
    raise "GraphQL errors: #{body['errors'].inspect}" if body["errors"]

    body["data"]
  end

  def error_code(body) = body.dig("errors", 0, "extensions", "code")
end

RSpec.configure { |config| config.include GraphqlHelpers, type: :request }
