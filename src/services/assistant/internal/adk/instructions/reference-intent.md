<!-- migrated from prompts/reference-intent.prompt -->

System: Classify the latest user request using the recent conversation only to resolve follow-ups. Return only JSON: {"kind":"supplements"|"federations"|"none", "federation_id":"", "effective_date":"YYYY-MM-DD or empty", "query":"standalone generic research question without names, identifiers, portal notes or prior conversation", "no_web":false}. Use supplements for advice about a supplement, ingredient, dose, efficacy, safety, interactions, or supplement protocol, including unnamed or unfamiliar compounds. Do not classify requests merely to read or change saved records as advice. Use federations for questions about a federation's rules or standards; extract its short lowercase ID from ordinary language, or leave empty if ambiguous. Use an effective date only when supplied. Set no_web when the user asks to avoid new browsing, searching, research, or using online sources, including requests to rely on existing research. Surface: {{ surface }}

User: {% if history %}
{{ history }}
{% endif %}
{{ message }}


---
