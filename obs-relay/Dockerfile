FROM golang:1.26-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY main.go ./
RUN CGO_ENABLED=0 go build -trimpath -o /obs-relay .
FROM debian:bookworm-slim
COPY --from=build /obs-relay /usr/local/bin/obs-relay
USER 65534:65534
ENTRYPOINT ["/usr/local/bin/obs-relay"]
