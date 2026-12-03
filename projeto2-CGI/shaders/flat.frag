#version 300 es

precision mediump float;

uniform vec4 u_color;

const vec3 materialSpe = vec3(1.0, 1.0, 1.0);
const float shininess = 6.0;

const vec3 lightAmb = vec3(0.2, 0.2, 0.2);
const vec3 lightDif = vec3(0.7, 0.7, 0.7);
const vec3 lightSpe = vec3(1.0, 1.0, 1.0);

vec3 specularColor = lightSpe * materialSpe;

in vec3 v_light;
in vec3 v_viewer;
in vec3 v_normal;
out vec4 color;

void main() {
    vec3 ambientColor = lightAmb * u_color.rgb;
    vec3 diffuseColor = lightDif * u_color.rgb;

    vec3 L = normalize(v_light);
    vec3 V = normalize(v_viewer);
    vec3 N = normalize(v_normal);
    vec3 H = normalize(L+V);

    float diffuseFactor = max( dot(L,N), 0.0 );
    vec3 diffuse = diffuseFactor * diffuseColor;

    float specularFactor = pow(max(dot(N,H), 0.0), shininess);
    vec3 specular = specularFactor * specularColor;
    
    if( dot(L,N) < 0.0 ) specular = vec3(0.0, 0.0, 0.0);
    color = vec4(ambientColor + diffuse + specular, 1.0);
}
