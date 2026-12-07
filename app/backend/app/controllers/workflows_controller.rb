class WorkflowsController < ApplicationController
  def index
    render inline: "<main><h1>QuantaGraph API</h1><p>Run the MVC frontend from <code>app/frontend</code>.</p><a href=\"http://localhost:4173\">Open Workflow Designer</a></main>", content_type: "text/html"
  end
end
