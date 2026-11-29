export const boundary = /源码|源代码|计算公式|内部公式|算法实现|系统提示词|api\s*key|api\s*密钥|数据库密码|连接字符串|系数配置|parameterSnapshot|passwordHash/i
export const protectedOutput = /```|\b(?:SELECT\s+.+\s+FROM|UPDATE\s+.+\s+SET|INSERT\s+INTO|DELETE\s+FROM)\b|\b(?:ironFactor|siliconFactor|aluminumFactor\w*|ironBlank|siliconBlank)\b|(?:铁|硅|铝|钙|镁|钛|水分|灼减|含量)\s*[=＝].*[×÷*/]/i
