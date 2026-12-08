class GraphqlController < ApplicationController
  protect_from_forgery with: :exception

  def execute
    variables = prepare_variables(params[:variables])
    result = QuantaRetinaSchema.execute(
      params[:query], variables: variables, operation_name: params[:operationName],
      context: { current_user: current_user }
    )
    render json: result
  rescue StandardError => error
    Rails.logger.error("GraphQL request failed: #{error.class}: #{error.message}")
    render json: { errors: [{ message: I18n.t("graphql.invalid_request"), extensions: { code: "BAD_REQUEST" } }] }, status: :bad_request
  end

  private

  def prepare_variables(value)
    case value
    when String then value.present? ? JSON.parse(value) : {}
    when Hash then value
    when ActionController::Parameters then value.to_unsafe_h
    else {}
    end
  end
end
