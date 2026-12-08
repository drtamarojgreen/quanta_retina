class WorkflowsController < ApplicationController
  # The API's landing page points to the designer when FRONTEND_URL is configured.
  def index
    frontend = ENV["FRONTEND_URL"].presence
    link = frontend ? %(<a href="#{ERB::Util.html_escape(frontend)}">#{ERB::Util.html_escape(t("landing.open_designer"))}</a>) : ""
    body = "<main><h1>#{ERB::Util.html_escape(t('landing.title'))}</h1><p>#{ERB::Util.html_escape(t('landing.run_frontend'))}</p>#{link}</main>"
    render html: body.html_safe
  end
end
