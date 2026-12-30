FROM golang:1.27-bookworm AS build
RUN apt-get update && apt-get install -y --no-install-recommends clang llvm libbpf-dev
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN go generate ./... && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /lamplight-agent .

FROM scratch
COPY --from=build /lamplight-agent /lamplight-agent
ENTRYPOINT ["/lamplight-agent"]
