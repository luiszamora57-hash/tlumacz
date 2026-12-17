import sys, json
sys.path.insert(0, '.')
from marian import generate_tokenizer_json
from transformers import AutoTokenizer
d = sys.argv[1]
tok = AutoTokenizer.from_pretrained(d)
j = generate_tokenizer_json(d, tok)
json.dump(j, open(d + '/tokenizer.json', 'w'), ensure_ascii=False)
print('tokens', len(j['model']['vocab']) if 'vocab' in j['model'] else '?')
