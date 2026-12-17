import sys, os
from onnxruntime.quantization import quantize_dynamic, QuantType
d = sys.argv[1]
os.makedirs(d + '/onnx', exist_ok=True)
for n in ['encoder_model', 'decoder_model_merged']:
    quantize_dynamic(f'{d}/{n}.onnx', f'{d}/onnx/{n}_quantized.onnx', weight_type=QuantType.QUInt8, per_channel=False, reduce_range=False, extra_options=dict(EnableSubgraph=True, MatMulConstBOnly=True))
    print(n, os.path.getsize(f'{d}/onnx/{n}_quantized.onnx')/1e6)
