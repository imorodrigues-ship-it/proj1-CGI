#version 300 es

precision mediump float;

const int MAX_LIGHTS = 8;

struct LightInfo {
    vec3 ambient;
    vec3 diffuse;
    vec3 specular;
    vec4 position;
    vec3 axis;
    float aperture;
    float cutoff;
};

struct MaterialInfo {
    vec3 Ka;
    vec3 Kd;
    vec3 Ks;
    float shininess;
};

uniform LightInfo u_lights[MAX_LIGHTS];
uniform MaterialInfo u_material;
uniform int u_n_lights;
uniform vec4 u_color;
uniform bool u_noLighting;

in vec3 v_posC;
in vec3 v_viewer;
in vec3 v_normal;
out vec4 color;

void main() {
    if (u_noLighting) {
        color = u_color;
        return;
    }

    vec3 V = normalize(v_viewer);
    vec3 N = normalize(v_normal);

    vec3 result = vec3(0.0, 0.0, 0.0);
    for (int i = 0; i < u_n_lights; i++) {

        vec3 L;
        float spot = 1.0;
        vec3 ambientColor = u_lights[i].ambient / 255.0 * u_material.Ka;
        vec3 diffuseColor = u_lights[i].diffuse / 255.0 * u_material.Kd;
        vec3 specularColor = u_lights[i].specular / 255.0 * u_material.Ks;

        if (u_lights[i].position.w == 0.0) L = normalize(u_lights[i].position.xyz);
        else {
            L = normalize(u_lights[i].position.xyz - v_posC);
            if (u_lights[i].aperture > 0.0) {
                float cosA = dot(-L, normalize(u_lights[i].axis));
                if (cosA < cos(radians(u_lights[i].aperture))) spot = 0.0;
                else spot = pow(cosA, u_lights[i].cutoff);
            }
        }

        vec3 H = normalize(L + V);

        float diffuseFactor = max( dot(L,N), 0.0 );
        vec3 diffuse = diffuseFactor * diffuseColor;

        float specularFactor = pow(max(dot(N,H), 0.0), u_material.shininess);
        vec3 specular = specularFactor * specularColor;

        if( dot(L,N) < 0.0 ) specular = vec3(0.0, 0.0, 0.0);
        result += ambientColor + spot * (diffuse + specular);
    }
    color = vec4(result, 1.0);
}
