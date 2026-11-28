FROM public.ecr.aws/lambda/python:3.12

COPY requirements.txt ${LAMBDA_TASK_ROOT}/
RUN pip install --no-cache-dir -r ${LAMBDA_TASK_ROOT}/requirements.txt

COPY __init__.py semantic.py sandbox.py templates.py runner.py handler.py ${LAMBDA_TASK_ROOT}/custom_frame_runner/

CMD ["custom_frame_runner.handler.lambda_handler"]
